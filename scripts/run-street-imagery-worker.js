#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { validateBuildJobSource } = require("./validate-data-sources");
const { preparePrivateQuarantineRoot } = require("./run-foundry-job");

const projectRoot = path.resolve(__dirname, "..");
const worldDataRoot = path.join(projectRoot, "data", "world");
const defaultWorldJobPath = path.join(
  worldDataRoot,
  "nha-trang-core-v1",
  "jobs",
  "downtown-preview.json",
);
const MAX_WORLD_JOB_BYTES = 256 * 1024;
const MAX_SOURCE_REGISTRY_BYTES = 1024 * 1024;
const MAX_WORLD_SOURCE_BYTES = 64 * 1024 * 1024;
const identifierPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const jobFilePattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.json$/;

class StreetImageryCliError extends Error {
  constructor(code, message, options = undefined) {
    super(message, options);
    this.name = "StreetImageryCliError";
    this.code = code;
  }
}

function isContained(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function assertPlainDirectory(directory, code, message) {
  let information;
  try {
    information = fs.lstatSync(directory);
  } catch (error) {
    throw new StreetImageryCliError(code, message, { cause: error });
  }
  if (!information.isDirectory() || information.isSymbolicLink()) {
    throw new StreetImageryCliError(code, message);
  }
  return directory;
}

function assertPlainFile(file, { code, message, maxBytes, expectedBytes }) {
  let information;
  try {
    information = fs.lstatSync(file);
  } catch (error) {
    throw new StreetImageryCliError(code, message, { cause: error });
  }
  if (
    !information.isFile() ||
    information.isSymbolicLink() ||
    information.size <= 0 ||
    information.size > maxBytes ||
    (expectedBytes !== undefined && information.size !== expectedBytes)
  ) {
    throw new StreetImageryCliError(code, message);
  }
  return information;
}

function assertPlainPathComponents(root, candidate, code, message) {
  const relative = path.relative(root, candidate);
  if (!isContained(root, candidate)) {
    throw new StreetImageryCliError(code, message);
  }
  let current = root;
  for (const component of relative.split(path.sep)) {
    current = path.join(current, component);
    let information;
    try {
      information = fs.lstatSync(current);
    } catch (error) {
      throw new StreetImageryCliError(code, message, { cause: error });
    }
    const isLast = current === candidate;
    if (
      information.isSymbolicLink() ||
      (isLast && !information.isFile()) ||
      (!isLast && !information.isDirectory())
    ) {
      throw new StreetImageryCliError(code, message);
    }
  }
  const rootRealPath = fs.realpathSync(root);
  const candidateRealPath = fs.realpathSync(candidate);
  if (!isContained(rootRealPath, candidateRealPath)) {
    throw new StreetImageryCliError(code, message);
  }
  return candidate;
}

/**
 * Discover the repository-owned world-job allowlist without following links.
 * Only direct JSON children of a release's `jobs` directory are admitted.
 */
function allowlistedWorldJobPaths() {
  assertPlainDirectory(
    worldDataRoot,
    "unsafe_street_imagery_world_job",
    "Street-imagery world jobs require a plain data/world directory.",
  );
  const jobs = [];
  for (const releaseEntry of fs.readdirSync(worldDataRoot, {
    withFileTypes: true,
  })) {
    if (
      !identifierPattern.test(releaseEntry.name) ||
      !releaseEntry.isDirectory()
    ) {
      continue;
    }
    const releaseRoot = path.join(worldDataRoot, releaseEntry.name);
    if (fs.lstatSync(releaseRoot).isSymbolicLink()) continue;
    const jobsRoot = path.join(releaseRoot, "jobs");
    if (!fs.existsSync(jobsRoot)) continue;
    const jobsInformation = fs.lstatSync(jobsRoot);
    if (!jobsInformation.isDirectory() || jobsInformation.isSymbolicLink()) {
      continue;
    }
    for (const jobEntry of fs.readdirSync(jobsRoot, { withFileTypes: true })) {
      if (!jobFilePattern.test(jobEntry.name) || !jobEntry.isFile()) continue;
      const jobPath = path.join(jobsRoot, jobEntry.name);
      const information = fs.lstatSync(jobPath);
      if (
        information.isSymbolicLink() ||
        information.size <= 0 ||
        information.size > MAX_WORLD_JOB_BYTES
      ) {
        continue;
      }
      jobs.push(jobPath);
    }
  }
  return Object.freeze(jobs.sort());
}

function resolveWorldJobPath(jobArgument = defaultWorldJobPath) {
  if (
    typeof jobArgument !== "string" ||
    jobArgument.length === 0 ||
    jobArgument.length > 512 ||
    jobArgument.includes("\0") ||
    jobArgument.includes("\\")
  ) {
    throw new StreetImageryCliError(
      "unsafe_street_imagery_world_job",
      "Street-imagery world jobs must use an allowlisted repository path.",
    );
  }
  const candidate = path.resolve(projectRoot, jobArgument);
  if (!allowlistedWorldJobPaths().includes(candidate)) {
    throw new StreetImageryCliError(
      "unsafe_street_imagery_world_job",
      "Street-imagery world jobs must be JSON files below a checked release jobs directory.",
    );
  }
  return assertPlainPathComponents(
    worldDataRoot,
    candidate,
    "unsafe_street_imagery_world_job",
    "Street-imagery world jobs must not use symbolic links.",
  );
}

function readJsonFile(file, { code, message, maxBytes }) {
  assertPlainFile(file, { code, message, maxBytes });
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new StreetImageryCliError(code, message, { cause: error });
  }
}

function resolveReleaseFile(releaseRoot, candidate, options) {
  if (typeof candidate !== "string" || candidate.length === 0) {
    throw new StreetImageryCliError(options.code, options.message);
  }
  const resolved = path.resolve(projectRoot, candidate);
  assertPlainPathComponents(
    releaseRoot,
    resolved,
    options.code,
    options.message,
  );
  assertPlainFile(resolved, options);
  return resolved;
}

function assertRegistryArtifactsAreReleaseLocal(registry, releaseRoot) {
  if (!Array.isArray(registry?.sources)) {
    throw new StreetImageryCliError(
      "invalid_street_imagery_source_registry",
      "Street-imagery world jobs require a valid source registry.",
    );
  }
  for (const source of registry.sources) {
    if (source?.review?.status !== "approved") continue;
    resolveReleaseFile(releaseRoot, source?.artifact?.path, {
      code: "unsafe_street_imagery_world_source",
      message:
        "Approved street-imagery world sources must be plain files inside their release.",
      maxBytes: MAX_WORLD_SOURCE_BYTES,
      expectedBytes: source?.artifact?.bytes,
    });
  }
}

function parseWorldJobInput(jobPath) {
  return readJsonFile(jobPath, {
    code: "invalid_street_imagery_world_job",
    message: "Street-imagery world job JSON is invalid or exceeds its budget.",
    maxBytes: MAX_WORLD_JOB_BYTES,
  });
}

function parseArguments(arguments_) {
  if (
    !Array.isArray(arguments_) ||
    arguments_.length > 1 ||
    arguments_.some(
      (argument) =>
        typeof argument !== "string" ||
        argument.length === 0 ||
        argument.startsWith("--"),
    )
  ) {
    throw new StreetImageryCliError(
      "invalid_street_imagery_arguments",
      "Provide at most one checked-in world-build job JSON path.",
    );
  }
  return arguments_[0];
}

/** Build one allowlisted checked-in world pack in memory without staging it. */
async function loadWorldPack(jobArgument = defaultWorldJobPath) {
  const jobPath = resolveWorldJobPath(jobArgument);
  const worldBuilderUrl = pathToFileURL(
    path.join(projectRoot, "src", "world", "build", "worldBuilder.mjs"),
  );
  const { buildWorldPack, defineWorldBuildJob } = await import(
    worldBuilderUrl.href
  );
  const job = defineWorldBuildJob(parseWorldJobInput(jobPath));
  const releaseRoot = path.dirname(path.dirname(jobPath));
  if (job.releaseId !== path.basename(releaseRoot)) {
    throw new StreetImageryCliError(
      "street_imagery_world_job_release_mismatch",
      "Street-imagery world job release ID must match its checked release directory.",
    );
  }
  const registryPath = path.join(releaseRoot, "DATA_SOURCES.json");
  const registry = readJsonFile(registryPath, {
    code: "invalid_street_imagery_source_registry",
    message: "Street-imagery world jobs require a bounded source registry.",
    maxBytes: MAX_SOURCE_REGISTRY_BYTES,
  });
  assertRegistryArtifactsAreReleaseLocal(registry, releaseRoot);
  validateBuildJobSource(job);
  const sourcePath = resolveReleaseFile(releaseRoot, job.source.path, {
    code: "unsafe_street_imagery_world_source",
    message:
      "The checked street-imagery world source must be a plain file inside its release.",
    maxBytes: MAX_WORLD_SOURCE_BYTES,
    expectedBytes: job.source.bytes,
  });
  const buildingSourcePath = job.buildingSource
    ? resolveReleaseFile(releaseRoot, job.buildingSource.path, {
        code: "unsafe_street_imagery_world_source",
        message:
          "The checked street-imagery building source must be a plain file inside its release.",
        maxBytes: MAX_WORLD_SOURCE_BYTES,
        expectedBytes: job.buildingSource.bytes,
      })
    : null;
  return buildWorldPack({
    job,
    sourceBytes: fs.readFileSync(sourcePath),
    buildingSourceBytes: buildingSourcePath
      ? fs.readFileSync(buildingSourcePath)
      : null,
  });
}

/** Preserve the original no-argument composition API. */
async function loadCurrentWorldPack() {
  return loadWorldPack(defaultWorldJobPath);
}

async function createPrivateQuarantine() {
  const rootDirectory = await preparePrivateQuarantineRoot();
  const quarantineUrl = pathToFileURL(
    path.join(
      projectRoot,
      "src",
      "world",
      "storage",
      "filesystemFoundryQuarantine.mjs",
    ),
  );
  const { createFilesystemFoundryQuarantine } = await import(
    quarantineUrl.href
  );
  return createFilesystemFoundryQuarantine({ rootDirectory });
}

function utcTimestamp(clock) {
  const supplied = clock();
  const date = supplied instanceof Date ? supplied : new Date(supplied);
  if (!Number.isFinite(date.getTime())) {
    const error = new Error("Street-imagery worker clock is invalid.");
    error.code = "invalid_street_imagery_clock";
    throw error;
  }
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function publicCandidate(candidate) {
  return {
    featureId: candidate?.binding?.featureId,
    observationId: candidate?.binding?.observationId,
    candidateId: candidate?.candidate?.candidateId,
    artifactSha256: candidate?.candidate?.artifact?.sha256,
    quarantineId: candidate?.candidate?.quarantine?.quarantineId,
    status: candidate?.status,
  };
}

function successOutput(result) {
  const outcome =
    result.status === "partial-failure"
      ? "partial"
      : result.status === "failed"
        ? "failure"
        : "success";
  return {
    service: "world-builder",
    event: "street_imagery_batch_completed",
    outcome,
    status: result.status,
    worldReleaseId: result.worldReleaseId,
    packId: result.packId,
    providerId: result.providerId,
    observedAt: result.observedAt,
    coverage: {
      queriedItems: result.coverage.queriedItems,
      admittedItems: result.coverage.admittedItems,
      matchedBuildings: result.coverage.matchedBuildings,
      attemptedCandidates: result.coverage.attemptedCandidates,
      quarantinedCandidates: result.coverage.quarantinedCandidates,
      failedCandidates: result.coverage.failedCandidates,
    },
    candidates: result.candidates.map(publicCandidate),
    failures: result.failures.map(({ featureId, observationId, code }) => ({
      featureId,
      observationId,
      code,
    })),
    approvalStatus: result.approval,
    publicationStatus: result.publication,
  };
}

function publicFailure(error) {
  const code =
    typeof error?.code === "string" &&
    /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(error.code)
      ? error.code
      : "street_imagery_worker_failed";
  return {
    service: "world-builder",
    event: "street_imagery_batch_failed",
    outcome: "failure",
    code,
    message:
      "Street-imagery processing failed closed; inspect private operator diagnostics.",
  };
}

/**
 * Run one finite background discovery/generation batch. Dependencies are
 * injectable so tests can prove the no-match path without using the network or
 * writing private candidate data.
 */
async function run({
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
  logger = console,
  worldPack,
  quarantine,
  batchRunner,
  worldJobArgument,
} = {}) {
  const [resolvedWorldPack, resolvedQuarantine, batchModule] =
    await Promise.all([
      worldPack
        ? Promise.resolve(worldPack)
        : loadWorldPack(
            worldJobArgument === undefined
              ? defaultWorldJobPath
              : worldJobArgument,
          ),
      quarantine ? Promise.resolve(quarantine) : createPrivateQuarantine(),
      batchRunner
        ? Promise.resolve(null)
        : import(
            pathToFileURL(
              path.join(
                projectRoot,
                "src",
                "world",
                "generation",
                "licensedStreetImageryBatch.mjs",
              ),
            ).href
          ),
    ]);
  const executeBatch = batchRunner || batchModule.runKartaViewBuildingBatch;
  const result = await executeBatch({
    worldPack: resolvedWorldPack,
    fetchImpl,
    quarantine: resolvedQuarantine,
    observedAt: utcTimestamp(clock),
  });
  const output = successOutput(result);
  logger.log(JSON.stringify(output));
  return output;
}

if (require.main === module) {
  let execution;
  try {
    const worldJobArgument = parseArguments(process.argv.slice(2));
    execution = run({ worldJobArgument });
  } catch (error) {
    execution = Promise.reject(error);
  }
  execution
    .then((output) => {
      if (output.outcome !== "success") process.exitCode = 1;
    })
    .catch((error) => {
      console.error(JSON.stringify(publicFailure(error)));
      process.exitCode = 1;
    });
}

module.exports = {
  MAX_SOURCE_REGISTRY_BYTES,
  MAX_WORLD_JOB_BYTES,
  MAX_WORLD_SOURCE_BYTES,
  allowlistedWorldJobPaths,
  createPrivateQuarantine,
  defaultWorldJobPath,
  loadCurrentWorldPack,
  loadWorldPack,
  parseArguments,
  publicFailure,
  resolveWorldJobPath,
  run,
  successOutput,
  utcTimestamp,
};
