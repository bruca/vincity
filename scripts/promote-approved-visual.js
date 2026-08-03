#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const {
  assertDirectoryPathHasNoSymlinks,
  resolveBelow,
  validateWorldGlb,
  writeContentAddressed,
} = require("./build-world");
const { validateBuildJobSource } = require("./validate-data-sources");

const projectRoot = path.resolve(__dirname, "..");
const worldDataRoot = path.join(projectRoot, "data", "world");
const stagingRoot = path.join(
  projectRoot,
  "data",
  "generated",
  "staging",
  "worlds",
);
const baseJobPath = path.join(
  worldDataRoot,
  "nha-trang-core-v1",
  "jobs",
  "downtown-preview.json",
);
const developmentVisualFeatureId = "osm-way-776833646-building";
const MAX_ATTESTATION_BYTES = 256 * 1024;
const MAX_CURATOR_REGISTRY_BYTES = 256 * 1024;
const trustedCuratorRegistryPath = path.join(
  worldDataRoot,
  "curators",
  "trusted-visual-curators.json",
);
const TRUSTED_CURATOR_REGISTRY_SHA256 =
  "34716da7d1ea24567ff3dd4b2d3b93ebb9d975d97cadf3282c441aa5a8abcece";

function stagingError(code, message, options = undefined) {
  const error = new Error(message, options);
  error.code = code;
  return error;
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

function readPlainJsonBelowRoot({
  root = worldDataRoot,
  candidatePath,
  label,
  maximumBytes,
  expectedSha256 = null,
}) {
  const rootInformation = fs.lstatSync(root);
  if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
    throw stagingError(
      `unsafe_${label.toLowerCase().replaceAll(" ", "_")}_path`,
      `${label} root must be a plain non-symbolic-link directory.`,
    );
  }
  const resolvedCandidate = resolveBelow(root, candidatePath, label);
  if (
    path.extname(resolvedCandidate) !== ".json" ||
    !isContained(root, resolvedCandidate)
  ) {
    throw stagingError(
      `unsafe_${label.toLowerCase().replaceAll(" ", "_")}_path`,
      `${label} must be a JSON file below data/world/.`,
    );
  }
  const relative = path.relative(root, resolvedCandidate);
  let current = root;
  const components = relative.split(path.sep).filter(Boolean);
  for (const [index, component] of components.entries()) {
    current = path.join(current, component);
    const information = fs.lstatSync(current);
    const isLast = index === components.length - 1;
    if (
      information.isSymbolicLink() ||
      (isLast ? !information.isFile() : !information.isDirectory())
    ) {
      throw stagingError(
        `unsafe_${label.toLowerCase().replaceAll(" ", "_")}_path`,
        `${label} path must contain no symbolic links and end in a regular file.`,
      );
    }
    if (isLast && (information.size <= 0 || information.size > maximumBytes)) {
      throw stagingError(
        `invalid_${label.toLowerCase().replaceAll(" ", "_")}_file`,
        `${label} must be no larger than ${maximumBytes} bytes.`,
      );
    }
  }
  const rootRealPath = fs.realpathSync(root);
  const realPath = fs.realpathSync(resolvedCandidate);
  if (!isContained(rootRealPath, realPath)) {
    throw stagingError(
      `unsafe_${label.toLowerCase().replaceAll(" ", "_")}_path`,
      `${label} path escaped data/world/.`,
    );
  }
  const bytes = fs.readFileSync(realPath);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (expectedSha256 !== null && digest !== expectedSha256) {
    throw stagingError(
      "trusted_curator_registry_hash_mismatch",
      "The checked trusted-curator registry does not match its reviewed repository hash.",
    );
  }
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw stagingError(
      `invalid_${label.toLowerCase().replaceAll(" ", "_")}_json`,
      `${label} is not valid JSON.`,
      { cause: error },
    );
  }
}

function readAttestation(attestationArgument) {
  if (!attestationArgument) {
    throw stagingError(
      "missing_human_curator_attestation",
      "Staging requires an external reviewed attestation JSON path below data/world/; no default or fixture approval exists.",
    );
  }
  const candidatePath = resolveBelow(
    worldDataRoot,
    attestationArgument,
    "Human curator attestation",
  );
  if (
    path.extname(candidatePath) !== ".json" ||
    !isContained(worldDataRoot, candidatePath)
  ) {
    throw stagingError(
      "unsafe_curator_attestation_path",
      "Human curator attestations must be JSON files below data/world/.",
    );
  }
  return readPlainJsonBelowRoot({
    candidatePath,
    label: "curator attestation",
    maximumBytes: MAX_ATTESTATION_BYTES,
  });
}

function readTrustedCuratorRegistry(
  candidatePath = trustedCuratorRegistryPath,
  expectedSha256 = TRUSTED_CURATOR_REGISTRY_SHA256,
) {
  return readPlainJsonBelowRoot({
    candidatePath,
    label: "trusted curator registry",
    maximumBytes: MAX_CURATOR_REGISTRY_BYTES,
    expectedSha256,
  });
}

async function run(attestationArgument) {
  const attestation = readAttestation(attestationArgument);
  const curatorRegistryInput = readTrustedCuratorRegistry();
  const worldBuilderUrl = pathToFileURL(
    path.join(projectRoot, "src", "world", "build", "worldBuilder.mjs"),
  );
  const developmentVisualUrl = pathToFileURL(
    path.join(
      projectRoot,
      "src",
      "world",
      "generation",
      "developmentVisualPreview.mjs",
    ),
  );
  const {
    buildWorldPack,
    defineWorldBuildJob,
    serializeWorldManifest,
    sha256,
  } = await import(worldBuilderUrl.href);
  const {
    createDeterministicBuildingVisualCandidate,
    defineHumanVisualPromotionAttestation,
    stageHumanReviewedVisualRelease,
  } = await import(developmentVisualUrl.href);
  const { defineTrustedCuratorRegistry } = await import(
    pathToFileURL(
      path.join(
        projectRoot,
        "src",
        "world",
        "generation",
        "visualReviewTrust.mjs",
      ),
    ).href
  );
  const curatorRegistry = defineTrustedCuratorRegistry(curatorRegistryInput);

  const baseJob = defineWorldBuildJob(
    JSON.parse(fs.readFileSync(baseJobPath, "utf8")),
  );
  validateBuildJobSource(baseJob);
  const sourceBytes = fs.readFileSync(
    resolveBelow(worldDataRoot, baseJob.source.path, "World build source"),
  );
  const basePack = buildWorldPack({ job: baseJob, sourceBytes });
  const candidateBundle = await createDeterministicBuildingVisualCandidate({
    worldPack: basePack,
    featureId: developmentVisualFeatureId,
  });
  const verifiedReview = defineHumanVisualPromotionAttestation(
    attestation,
    candidateBundle,
    curatorRegistry,
  );
  const definedAttestation = verifiedReview.attestation;
  const promotedJob = defineWorldBuildJob({
    ...baseJob,
    jobId: definedAttestation.promotionId,
    releaseId: definedAttestation.newWorldReleaseId,
  });
  const promotedBasePack = buildWorldPack({
    job: promotedJob,
    sourceBytes,
  });
  const result = stageHumanReviewedVisualRelease({
    promotedWorldPack: promotedBasePack,
    candidateBundle,
    attestation: definedAttestation,
    curatorRegistry,
  });
  const gltfValidation = await validateWorldGlb(result);
  const packRoot = path.join(
    stagingRoot,
    definedAttestation.newWorldReleaseId,
    promotedJob.packId,
  );
  assertDirectoryPathHasNoSymlinks(packRoot, "Reviewed visual staging root");
  for (const asset of result.assets) {
    const destination = resolveBelow(
      packRoot,
      path.join(packRoot, asset.path),
      "Promoted world asset",
    );
    writeContentAddressed(destination, asset.bytes);
  }
  const manifestBytes = serializeWorldManifest(result.manifest);
  const manifestDigest = sha256(manifestBytes);
  const immutableManifest = path.join(
    packRoot,
    "manifests",
    `${manifestDigest}.json`,
  );
  writeContentAddressed(immutableManifest, manifestBytes);
  console.log(
    JSON.stringify({
      service: "world-builder",
      event: "human_reviewed_visual_release_staged",
      promotionId: definedAttestation.promotionId,
      baseWorldReleaseId: definedAttestation.baseWorldReleaseId,
      worldReleaseId: definedAttestation.newWorldReleaseId,
      packId: promotedJob.packId,
      featureId: definedAttestation.featureId,
      approvedSha256: definedAttestation.approvedSha256,
      approvedValidationSha256: definedAttestation.approvedValidationSha256,
      approvedProvenanceSha256: definedAttestation.approvedProvenanceSha256,
      approvedInputRightsSha256: definedAttestation.approvedInputRightsSha256,
      approvedOutputLicenseSha256:
        definedAttestation.approvedOutputLicenseSha256,
      registryId: definedAttestation.registryId,
      curatorId: verifiedReview.curator.curatorId,
      curatorKeySha256: verifiedReview.curator.publicKeySha256,
      manifestSha256: manifestDigest,
      gltfValidation,
      publicationStatus: "staged-new-world-release",
      output: path.relative(projectRoot, packRoot),
    }),
  );
  return { ...result, manifestDigest, packRoot };
}

if (require.main === module) {
  const execution =
    process.argv.length > 3
      ? Promise.reject(
          stagingError(
            "invalid_curator_attestation_arguments",
            "Provide exactly one human curator attestation JSON path.",
          ),
        )
      : run(process.argv[2]);
  execution.catch((error) => {
    console.error(
      JSON.stringify({
        service: "world-builder",
        event: "human_reviewed_visual_release_stage_failed",
        code: error.code || "visual_promotion_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  });
}

module.exports = {
  MAX_ATTESTATION_BYTES,
  MAX_CURATOR_REGISTRY_BYTES,
  TRUSTED_CURATOR_REGISTRY_SHA256,
  readAttestation,
  readPlainJsonBelowRoot,
  readTrustedCuratorRegistry,
  run,
  stagingRoot,
  trustedCuratorRegistryPath,
  worldDataRoot,
};
