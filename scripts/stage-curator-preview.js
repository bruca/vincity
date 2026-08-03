#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  assertDirectoryPathHasNoSymlinks,
  copyClientPublicAssets,
  resolveBelow,
  validateWorldGlb,
  writeContentAddressed,
} = require("./build-world");
const {
  loadWorldPack,
  resolveWorldJobPath,
} = require("./run-street-imagery-worker");
const { quarantineRoot } = require("./run-foundry-job");

const projectRoot = path.resolve(__dirname, "..");
const curatorPreviewPublicRoot = path.join(
  projectRoot,
  "data",
  "generated",
  "curator-preview",
  "public",
);
const REQUIRED_RELEASE_ID = "nha-trang-core-v2";
const REQUIRED_PACK_ID = "nha-trang-downtown-northwest-preview";
const QUARANTINE_ID_PATTERN = /^foundry-[a-f0-9]{64}$/;

class CuratorPreviewCliError extends Error {
  constructor(code, message, options = undefined) {
    super(message, options);
    this.name = "CuratorPreviewCliError";
    this.code = code;
  }
}

function parseArguments(arguments_) {
  if (
    !Array.isArray(arguments_) ||
    arguments_.length !== 2 ||
    arguments_.some(
      (argument) =>
        typeof argument !== "string" ||
        argument.length === 0 ||
        argument.length > 512 ||
        argument.startsWith("--") ||
        argument.includes("\0"),
    )
  ) {
    throw new CuratorPreviewCliError(
      "invalid_curator_preview_arguments",
      "Provide one checked v2 world-job path and one Foundry quarantine ID; neither has a default.",
    );
  }
  const [worldJobArgument, quarantineId] = arguments_;
  if (!QUARANTINE_ID_PATTERN.test(quarantineId)) {
    throw new CuratorPreviewCliError(
      "invalid_curator_preview_quarantine_id",
      "The curator preview requires one exact Foundry quarantine ID.",
    );
  }
  return { worldJobArgument, quarantineId };
}

function assertCheckedV2Job(worldJobArgument) {
  const resolved = resolveWorldJobPath(worldJobArgument);
  const requiredRoot = path.join(
    projectRoot,
    "data",
    "world",
    REQUIRED_RELEASE_ID,
    "jobs",
  );
  const requiredJob = path.join(
    requiredRoot,
    "downtown-northwest-preview.json",
  );
  if (resolved !== requiredJob) {
    throw new CuratorPreviewCliError(
      "curator_preview_requires_v2_job",
      "Curator preview staging accepts only a checked nha-trang-core-v2 job.",
    );
  }
  return resolved;
}

function writeAtomic(destination, bytes) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, bytes, { flag: "wx" });
  try {
    fs.renameSync(temporary, destination);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function publicFailure(error) {
  const code =
    typeof error?.code === "string" &&
    /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(error.code)
      ? error.code
      : "curator_preview_stage_failed";
  return {
    service: "world-builder",
    event: "curator_preview_stage_failed",
    outcome: "failure",
    code,
    message:
      "Curator preview staging failed closed; inspect private operator diagnostics.",
  };
}

function successOutput(result, manifestSha256, packRoot, gltfValidation) {
  return {
    service: "world-builder",
    event: "curator_preview_staged",
    outcome: "success",
    worldReleaseId: result.summary.worldReleaseId,
    packId: result.summary.packId,
    featureId: result.summary.featureId,
    candidateId: result.summary.candidateId,
    artifactSha256: result.summary.artifactSha256,
    manifestSha256,
    reviewStatus: result.summary.reviewStatus,
    publicationStatus: result.summary.publicationStatus,
    gltfValidation,
    output: path.relative(projectRoot, packRoot),
  };
}

/** Write a completely validated in-memory closure into its isolated root. */
async function stageValidatedClosure(
  result,
  serializeWorldManifest,
  sha256,
  {
    publicRoot = curatorPreviewPublicRoot,
    copyPublicAssetsImpl = copyClientPublicAssets,
  } = {},
) {
  const resolvedPublicRoot = assertDirectoryPathHasNoSymlinks(
    publicRoot,
    "Curator-preview public root",
  );
  const publicParent = assertDirectoryPathHasNoSymlinks(
    path.dirname(resolvedPublicRoot),
    "Curator-preview root parent",
  );
  fs.mkdirSync(publicParent, { recursive: true });
  const publicBasename = path.basename(resolvedPublicRoot);
  const stagedPublicRoot = resolveBelow(
    publicParent,
    path.join(publicParent, `.${publicBasename}.stage-${process.pid}`),
    "Staged curator-preview public root",
  );
  const previousPublicRoot = resolveBelow(
    publicParent,
    path.join(publicParent, `.${publicBasename}.previous-${process.pid}`),
    "Previous curator-preview public root",
  );
  assertDirectoryPathHasNoSymlinks(
    stagedPublicRoot,
    "Staged curator-preview public root",
  );
  assertDirectoryPathHasNoSymlinks(
    previousPublicRoot,
    "Previous curator-preview public root",
  );
  for (const temporaryRoot of [stagedPublicRoot, previousPublicRoot]) {
    if (fs.existsSync(temporaryRoot)) {
      fs.rmSync(temporaryRoot, { force: true, recursive: true });
    }
  }

  const generatedWorldRoot = path.join(stagedPublicRoot, "worlds");
  fs.mkdirSync(generatedWorldRoot, { recursive: true });
  const packId = result.manifest.packId;
  const stagedPackRoot = resolveBelow(
    stagedPublicRoot,
    path.join(generatedWorldRoot, packId),
    "Staged curator-preview pack",
  );
  assertDirectoryPathHasNoSymlinks(
    stagedPackRoot,
    "Curator-preview staged pack",
  );
  try {
    copyPublicAssetsImpl(stagedPublicRoot);
    for (const asset of result.assets) {
      const destination = resolveBelow(
        stagedPackRoot,
        path.join(stagedPackRoot, asset.path),
        "Curator-preview asset",
      );
      writeContentAddressed(destination, asset.bytes);
    }
    const manifestBytes = serializeWorldManifest(result.manifest);
    const manifestSha256 = sha256(manifestBytes);
    writeContentAddressed(
      path.join(stagedPackRoot, "manifests", `${manifestSha256}.json`),
      manifestBytes,
    );
    writeAtomic(path.join(stagedPackRoot, "manifest.json"), manifestBytes);

    const hadPreviousRoot = fs.existsSync(resolvedPublicRoot);
    if (hadPreviousRoot) {
      fs.renameSync(resolvedPublicRoot, previousPublicRoot);
    }
    try {
      fs.renameSync(stagedPublicRoot, resolvedPublicRoot);
    } catch (error) {
      if (hadPreviousRoot && !fs.existsSync(resolvedPublicRoot)) {
        fs.renameSync(previousPublicRoot, resolvedPublicRoot);
      }
      throw error;
    }
    if (hadPreviousRoot) {
      assertDirectoryPathHasNoSymlinks(
        previousPublicRoot,
        "Previous curator-preview public root",
      );
      fs.rmSync(previousPublicRoot, { force: true, recursive: true });
    }
    return {
      manifestSha256,
      packRoot: path.join(resolvedPublicRoot, "worlds", packId),
    };
  } catch (error) {
    if (fs.existsSync(stagedPublicRoot)) {
      assertDirectoryPathHasNoSymlinks(
        stagedPublicRoot,
        "Failed curator-preview stage",
      );
      fs.rmSync(stagedPublicRoot, { force: true, recursive: true });
    }
    throw error;
  }
}

async function run({ worldJobArgument, quarantineId, logger = console }) {
  const checkedWorldJob = assertCheckedV2Job(worldJobArgument);
  const [worldPack, storage, preview, builder] = await Promise.all([
    loadWorldPack(checkedWorldJob),
    import(
      pathToFileURL(
        path.join(
          projectRoot,
          "src",
          "world",
          "storage",
          "filesystemFoundryQuarantine.mjs",
        ),
      ).href
    ),
    import(
      pathToFileURL(
        path.join(
          projectRoot,
          "src",
          "world",
          "generation",
          "licensedCuratorPreview.mjs",
        ),
      ).href
    ),
    import(
      pathToFileURL(
        path.join(projectRoot, "src", "world", "build", "worldBuilder.mjs"),
      ).href
    ),
  ]);
  if (
    worldPack.manifest.releaseId !== REQUIRED_RELEASE_ID ||
    worldPack.manifest.packId !== REQUIRED_PACK_ID
  ) {
    throw new CuratorPreviewCliError(
      "curator_preview_requires_v2_job",
      "The checked job does not build the required v2 curator-preview pack.",
    );
  }
  const quarantineCandidate = await storage.readFilesystemFoundryCandidate({
    rootDirectory: quarantineRoot,
    quarantineId,
  });
  const result = await preview.stageLicensedCuratorVisualPreview({
    worldPack,
    quarantineCandidate,
  });

  // These are the final read-only gates. No output directory is touched until
  // the complete world closure, including the normalized preview, passes.
  const gltfValidation = await validateWorldGlb(result);
  const serializedManifest = builder.serializeWorldManifest(result.manifest);
  const expectedManifestSha256 = builder.sha256(serializedManifest);
  if (
    !Array.isArray(result.assets) ||
    result.assets.length !== result.manifest.artifacts.length ||
    expectedManifestSha256.length !== 64
  ) {
    throw new CuratorPreviewCliError(
      "invalid_curator_preview_closure",
      "The validated curator-preview manifest closure is incomplete.",
    );
  }
  const staged = await stageValidatedClosure(
    result,
    builder.serializeWorldManifest,
    builder.sha256,
  );
  if (staged.manifestSha256 !== expectedManifestSha256) {
    throw new CuratorPreviewCliError(
      "curator_preview_manifest_drift",
      "The staged curator-preview manifest changed after validation.",
    );
  }
  const output = successOutput(
    result,
    staged.manifestSha256,
    staged.packRoot,
    gltfValidation,
  );
  logger.log(JSON.stringify(output));
  return output;
}

if (require.main === module) {
  let execution;
  try {
    execution = run(parseArguments(process.argv.slice(2)));
  } catch (error) {
    execution = Promise.reject(error);
  }
  execution.catch((error) => {
    console.error(JSON.stringify(publicFailure(error)));
    process.exitCode = 1;
  });
}

module.exports = {
  CuratorPreviewCliError,
  assertCheckedV2Job,
  curatorPreviewPublicRoot,
  parseArguments,
  publicFailure,
  run,
  stageValidatedClosure,
  successOutput,
};
