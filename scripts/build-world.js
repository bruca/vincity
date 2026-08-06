#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const { validateBytes } = require("gltf-validator");
const { validateBuildJobSource } = require("./validate-data-sources");

const projectRoot = path.resolve(__dirname, "..");
const worldDataRoot = path.join(projectRoot, "data", "world");
const baseGeneratedPublicRoot = path.join(
  projectRoot,
  "data",
  "generated",
  "public",
);
const developmentGeneratedPublicRoot = path.join(
  projectRoot,
  "data",
  "generated",
  "development",
  "public",
);
const generatedRoot = path.join(projectRoot, "data", "generated");
const defaultJob = path.join(
  worldDataRoot,
  "nha-trang-downtown-v3",
  "jobs",
  "downtown-corridor-preview.json",
);
const clientPublicRoot = path.join(projectRoot, "src", "client", "public");
const developmentVisualFeatureId =
  "overture-08f49112-38d8-49c8-8348-cf21b050bd1d-building";

function resolveBelow(root, candidate, label) {
  const resolved = path.resolve(projectRoot, candidate);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error(
      `${label} must remain below ${path.relative(projectRoot, root)}.`,
    );
  }
  return resolved;
}

function writeAtomic(destination, bytes) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, bytes, { flag: "wx" });
  fs.renameSync(temporary, destination);
}

function contentAddressedError(code, message, options = undefined) {
  const error = new Error(message, options);
  error.code = code;
  return error;
}

function verifyContentAddressedFile(destination, expectedBytes) {
  const information = fs.lstatSync(destination);
  if (!information.isFile() || information.isSymbolicLink()) {
    throw contentAddressedError(
      "unsafe_content_addressed_object",
      "A content-addressed destination must be a regular non-symbolic-link file.",
    );
  }
  const actualBytes = fs.readFileSync(destination);
  const expectedHash = path
    .basename(destination)
    .match(/^([a-f0-9]{64})\./)?.[1];
  const actualHash = createHash("sha256").update(actualBytes).digest("hex");
  if (
    !expectedHash ||
    actualHash !== expectedHash ||
    actualBytes.length !== expectedBytes.length ||
    !actualBytes.equals(expectedBytes)
  ) {
    throw contentAddressedError(
      "content_addressed_object_conflict",
      "An existing content-addressed object does not contain the exact expected bytes.",
    );
  }
}

/**
 * Create an immutable object without overwriting, or prove an existing object
 * contains the exact bytes named by its SHA-256 path.
 */
function writeContentAddressed(destination, bytes) {
  const expectedBytes = Buffer.from(bytes);
  const expectedHash = path
    .basename(destination)
    .match(/^([a-f0-9]{64})\./)?.[1];
  const suppliedHash = createHash("sha256").update(expectedBytes).digest("hex");
  if (!expectedHash || suppliedHash !== expectedHash) {
    throw contentAddressedError(
      "content_addressed_path_mismatch",
      "Content-addressed bytes must match the SHA-256 encoded by their destination path.",
    );
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (fs.existsSync(destination)) {
    verifyContentAddressedFile(destination, expectedBytes);
    return false;
  }
  const temporary = `${destination}.${process.pid}.content.tmp`;
  fs.writeFileSync(temporary, expectedBytes, { flag: "wx" });
  try {
    try {
      fs.linkSync(temporary, destination);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  verifyContentAddressedFile(destination, expectedBytes);
  return true;
}

function generatedPublicRootForVariant(
  includeDevelopmentVisualPreview,
  useDevelopmentOutput = includeDevelopmentVisualPreview,
) {
  return useDevelopmentOutput
    ? developmentGeneratedPublicRoot
    : baseGeneratedPublicRoot;
}

function assertDirectoryPathHasNoSymlinks(candidate, label) {
  const resolved = path.resolve(candidate);
  resolveBelow(projectRoot, resolved, label);
  const relative = path.relative(projectRoot, resolved);
  let current = projectRoot;
  for (const component of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    if (!fs.existsSync(current)) break;
    const information = fs.lstatSync(current);
    if (information.isSymbolicLink()) {
      const error = new Error(`${label} must not contain symbolic links.`);
      error.code = "unsafe_generated_output_path";
      throw error;
    }
    if (!information.isDirectory()) {
      const error = new Error(`${label} must contain only directories.`);
      error.code = "unsafe_generated_output_path";
      throw error;
    }
  }
  return resolved;
}

function replaceGeneratedPackDirectory({ worldRoot, packId, stagedPackRoot }) {
  const resolvedWorldRoot = assertDirectoryPathHasNoSymlinks(
    worldRoot,
    "Generated worlds root",
  );
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(packId)) {
    const error = new Error("Generated pack ID is unsafe.");
    error.code = "unsafe_generated_pack_id";
    throw error;
  }
  const packRoot = resolveBelow(
    resolvedWorldRoot,
    path.join(resolvedWorldRoot, packId),
    "Generated pack",
  );
  const expectedStagedPackRoot = resolveBelow(
    resolvedWorldRoot,
    path.join(resolvedWorldRoot, `.${packId}.stage-${process.pid}`),
    "Staged generated pack",
  );
  if (path.resolve(stagedPackRoot) !== expectedStagedPackRoot) {
    const error = new Error("Staged generated pack path is unsafe.");
    error.code = "unsafe_generated_output_path";
    throw error;
  }
  assertDirectoryPathHasNoSymlinks(stagedPackRoot, "Staged generated pack");
  if (!fs.existsSync(stagedPackRoot)) {
    const error = new Error("Staged generated pack is missing.");
    error.code = "missing_generated_pack_stage";
    throw error;
  }

  const previousPackRoot = resolveBelow(
    resolvedWorldRoot,
    path.join(resolvedWorldRoot, `.${packId}.previous-${process.pid}`),
    "Previous generated pack",
  );
  assertDirectoryPathHasNoSymlinks(packRoot, "Generated pack");
  assertDirectoryPathHasNoSymlinks(previousPackRoot, "Previous generated pack");
  if (fs.existsSync(previousPackRoot)) {
    fs.rmSync(previousPackRoot, { force: true, recursive: true });
  }

  const hadPreviousPack = fs.existsSync(packRoot);
  if (hadPreviousPack) fs.renameSync(packRoot, previousPackRoot);
  try {
    fs.renameSync(stagedPackRoot, packRoot);
  } catch (error) {
    if (hadPreviousPack && !fs.existsSync(packRoot)) {
      fs.renameSync(previousPackRoot, packRoot);
    }
    throw error;
  }
  if (hadPreviousPack) {
    assertDirectoryPathHasNoSymlinks(
      previousPackRoot,
      "Previous generated pack",
    );
    fs.rmSync(previousPackRoot, { force: true, recursive: true });
  }
  return packRoot;
}

function copyClientPublicAssets(generatedPublicRoot = baseGeneratedPublicRoot) {
  assertDirectoryPathHasNoSymlinks(
    generatedPublicRoot,
    "Generated public root",
  );
  fs.mkdirSync(generatedPublicRoot, { recursive: true });
  const entries = fs
    .readdirSync(clientPublicRoot, { recursive: true, withFileTypes: true })
    .sort((left, right) => {
      const leftPath = path.relative(
        clientPublicRoot,
        path.join(left.parentPath || left.path, left.name),
      );
      const rightPath = path.relative(
        clientPublicRoot,
        path.join(right.parentPath || right.path, right.name),
      );
      return leftPath.localeCompare(rightPath);
    });
  for (const entry of entries) {
    const source = path.join(entry.parentPath || entry.path, entry.name);
    const information = fs.lstatSync(source);
    if (information.isSymbolicLink()) {
      throw new Error("Client public assets must not contain symbolic links.");
    }
    if (entry.isDirectory()) continue;
    if (!entry.isFile() || !information.isFile()) {
      throw new Error(
        "Client public assets may contain only files and directories.",
      );
    }
    const filename = path.relative(clientPublicRoot, source);
    const destination = resolveBelow(
      generatedPublicRoot,
      path.join(generatedPublicRoot, filename),
      "Client public asset",
    );
    writeAtomic(destination, fs.readFileSync(source));
  }
}

async function validateWorldGlb(result) {
  const glbs = result.assets.filter(({ extension }) => extension === "glb");
  if (glbs.length === 0)
    throw new Error("World pack has no GLB render artifacts.");
  const reports = [];
  let validatorVersion = null;
  for (const glb of glbs) {
    const report = await validateBytes(new Uint8Array(glb.bytes), {
      uri: glb.path,
      maxIssues: 100,
    });
    validatorVersion = report.validatorVersion;
    if (report.issues.numErrors > 0 || report.issues.numWarnings > 0) {
      const error = new Error(
        `${glb.path} glTF validation found ${report.issues.numErrors} errors and ${report.issues.numWarnings} warnings.`,
      );
      error.code = "gltf_validation_failed";
      throw error;
    }
    reports.push({
      artifact: glb.path,
      errors: report.issues.numErrors,
      warnings: report.issues.numWarnings,
      infos: report.issues.numInfos,
    });
  }
  return {
    validatorVersion,
    artifactCount: reports.length,
    errors: reports.reduce((count, report) => count + report.errors, 0),
    warnings: reports.reduce((count, report) => count + report.warnings, 0),
    infos: reports.reduce((count, report) => count + report.infos, 0),
    artifacts: reports,
  };
}

async function run(
  jobArgument = process.env.WORLD_BUILD_JOB || defaultJob,
  {
    includeDevelopmentVisualPreview = false,
    useDevelopmentOutput = includeDevelopmentVisualPreview,
    outputPublicRoot = undefined,
    logger = console,
  } = {},
) {
  if (includeDevelopmentVisualPreview && !useDevelopmentOutput) {
    throw new Error(
      "Development visual candidates may be written only to the isolated development output.",
    );
  }
  const moduleUrl = pathToFileURL(
    path.join(projectRoot, "src", "world", "build", "worldBuilder.mjs"),
  );
  const {
    buildWorldPack,
    defineWorldBuildJob,
    serializeWorldManifest,
    sha256,
  } = await import(moduleUrl.href);
  const jobPath = resolveBelow(worldDataRoot, jobArgument, "World build job");
  const job = defineWorldBuildJob(JSON.parse(fs.readFileSync(jobPath, "utf8")));
  validateBuildJobSource(job);
  const sourcePath = resolveBelow(
    worldDataRoot,
    job.source.path,
    "World build source",
  );
  const sourceBytes = fs.readFileSync(sourcePath);
  const buildingSourceBytes = job.buildingSource
    ? fs.readFileSync(
        resolveBelow(
          worldDataRoot,
          job.buildingSource.path,
          "World building source",
        ),
      )
    : null;
  const baseResult = buildWorldPack({
    job,
    sourceBytes,
    buildingSourceBytes,
  });
  logger.log(
    JSON.stringify({
      service: "world-builder",
      event: "base_world_pack_staged",
      jobId: job.jobId,
      releaseId: job.releaseId,
      packId: job.packId,
      reviewStatus: "not-applicable",
      publicationStatus: "not-published",
    }),
  );
  let result = baseResult;
  let developmentVisualSummary = null;
  if (includeDevelopmentVisualPreview) {
    const developmentModuleUrl = pathToFileURL(
      path.join(
        projectRoot,
        "src",
        "world",
        "generation",
        "developmentVisualPreview.mjs",
      ),
    );
    const {
      createDeterministicBuildingVisualCandidate,
      stageDevelopmentVisualPreview,
    } = await import(developmentModuleUrl.href);
    const candidateBundle = await createDeterministicBuildingVisualCandidate({
      worldPack: baseResult,
      featureId: developmentVisualFeatureId,
    });
    result = stageDevelopmentVisualPreview({
      worldPack: baseResult,
      candidateBundle,
    });
    developmentVisualSummary = {
      featureId: developmentVisualFeatureId,
      candidateSha256: candidateBundle.candidate.artifact.sha256,
      reviewStatus: "pending",
      publicationStatus: "not-published",
    };
    logger.log(
      JSON.stringify({
        service: "world-builder",
        event: "development_visual_preview_staged",
        releaseId: job.releaseId,
        packId: job.packId,
        featureId: developmentVisualFeatureId,
        candidateId: candidateBundle.candidate.candidateId,
        candidateSha256: candidateBundle.candidate.artifact.sha256,
        validationSha256: candidateBundle.validationSha256,
        reviewStatus: "pending",
        publicationStatus: "not-published",
      }),
    );
  }
  const gltfValidation = await validateWorldGlb(result);
  const generatedPublicRoot = outputPublicRoot
    ? resolveBelow(generatedRoot, outputPublicRoot, "Generated public root")
    : generatedPublicRootForVariant(
        includeDevelopmentVisualPreview,
        useDevelopmentOutput,
      );
  assertDirectoryPathHasNoSymlinks(
    generatedPublicRoot,
    "Generated public root",
  );
  const generatedWorldRoot = path.join(generatedPublicRoot, "worlds");
  assertDirectoryPathHasNoSymlinks(generatedWorldRoot, "Generated worlds root");
  fs.mkdirSync(generatedWorldRoot, { recursive: true });
  const stagedPackRoot = path.join(
    generatedWorldRoot,
    `.${job.packId}.stage-${process.pid}`,
  );
  assertDirectoryPathHasNoSymlinks(stagedPackRoot, "Staged generated pack");
  if (fs.existsSync(stagedPackRoot)) {
    fs.rmSync(stagedPackRoot, { force: true, recursive: true });
  }

  for (const asset of result.assets) {
    const destination = resolveBelow(
      stagedPackRoot,
      path.join(stagedPackRoot, asset.path),
      "Generated asset",
    );
    writeContentAddressed(destination, asset.bytes);
  }
  const manifestBytes = serializeWorldManifest(result.manifest);
  const manifestDigest = sha256(manifestBytes);
  const immutableManifest = path.join(
    stagedPackRoot,
    "manifests",
    `${manifestDigest}.json`,
  );
  writeContentAddressed(immutableManifest, manifestBytes);
  writeAtomic(path.join(stagedPackRoot, "manifest.json"), manifestBytes);
  const packRoot = replaceGeneratedPackDirectory({
    worldRoot: generatedWorldRoot,
    packId: job.packId,
    stagedPackRoot,
  });
  copyClientPublicAssets(generatedPublicRoot);

  const report = result.manifest.artifacts.find(
    ({ id }) => id === "build-report",
  );
  logger.log(
    JSON.stringify({
      service: "world-builder",
      event: "world_pack_staged",
      jobId: job.jobId,
      packId: job.packId,
      buildVariant: includeDevelopmentVisualPreview
        ? "development-visual"
        : useDevelopmentOutput
          ? "development-base"
          : "base",
      manifestSha256: manifestDigest,
      artifactCount: result.manifest.artifacts.length,
      gltfValidation,
      developmentVisualPreview: developmentVisualSummary,
      report: report.url,
      output: path.relative(projectRoot, packRoot),
    }),
  );
  return { ...result, manifestDigest, packRoot };
}

function parseArguments(arguments_) {
  let includeDevelopmentVisualPreview = false;
  let useDevelopmentOutput = false;
  let developmentOutputExplicit = false;
  let jobArgument;
  for (const argument of arguments_) {
    if (argument === "--development-visual-preview") {
      if (includeDevelopmentVisualPreview || developmentOutputExplicit) {
        throw new Error(
          "The development visual preview flag may be supplied only once and cannot be combined with the development-output flag.",
        );
      }
      includeDevelopmentVisualPreview = true;
      useDevelopmentOutput = true;
      continue;
    }
    if (argument === "--development-output") {
      if (useDevelopmentOutput) {
        throw new Error(
          "The development output flag may be supplied only once and cannot be combined with the visual-preview flag.",
        );
      }
      useDevelopmentOutput = true;
      developmentOutputExplicit = true;
      continue;
    }
    if (argument.startsWith("--") || jobArgument !== undefined) {
      throw new Error(
        "Usage: node scripts/build-world.js [--development-visual-preview|--development-output] [world-build-job.json]",
      );
    }
    jobArgument = argument;
  }
  return {
    includeDevelopmentVisualPreview,
    useDevelopmentOutput,
    jobArgument,
  };
}

if (require.main === module) {
  let execution;
  try {
    const options = parseArguments(process.argv.slice(2));
    execution = run(options.jobArgument, options);
  } catch (error) {
    execution = Promise.reject(error);
  }
  execution.catch((error) => {
    console.error(
      JSON.stringify({
        service: "world-builder",
        event: "world_pack_failed",
        code: error.code || "world_build_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  });
}

module.exports = {
  assertDirectoryPathHasNoSymlinks,
  baseGeneratedPublicRoot,
  copyClientPublicAssets,
  developmentGeneratedPublicRoot,
  generatedPublicRootForVariant,
  parseArguments,
  replaceGeneratedPackDirectory,
  resolveBelow,
  run,
  validateWorldGlb,
  writeAtomic,
  writeContentAddressed,
};
