#!/usr/bin/env node
"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  assertDirectoryPathHasNoSymlinks,
  resolveBelow,
} = require("./build-world");

const projectRoot = path.resolve(__dirname, "..");
const generatedRoot = path.join(projectRoot, "data", "generated");
const sourcePublicRoot = path.join(generatedRoot, "public");
const sourcePackId = "nha-trang-downtown-corridor-preview";
const sourceReleaseId = "nha-trang-downtown-v3";
const clientPublicRoot = path.join(generatedRoot, "client", "public");
const staticPublicRoot = path.join(projectRoot, "src", "client", "public");
const ARTIFACT_PATH_PATTERN = /^objects\/([a-f0-9]{64})\.[a-z0-9.-]+$/;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertPlainTree(root, label) {
  assertDirectoryPathHasNoSymlinks(root, label);
  const rootInformation = fs.lstatSync(root);
  if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
    throw new Error(`${label} must be a plain directory.`);
  }
  for (const entry of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const parent = entry.parentPath || entry.path;
    const candidate = path.join(parent, entry.name);
    const information = fs.lstatSync(candidate);
    if (information.isSymbolicLink()) {
      throw new Error(`${label} must not contain symbolic links.`);
    }
    if (!information.isDirectory() && !information.isFile()) {
      throw new Error(`${label} may contain only directories and files.`);
    }
  }
}

function relativeFiles(root) {
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(
        root,
        path.join(entry.parentPath || entry.path, entry.name),
      ),
    )
    .sort();
}

function readExpectedManifest(packRoot) {
  const manifestPath = path.join(packRoot, "manifest.json");
  const information = fs.lstatSync(manifestPath);
  if (!information.isFile() || information.isSymbolicLink()) {
    throw new Error(
      "The production client world manifest must be a plain file.",
    );
  }
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  if (
    manifest.releaseId !== sourceReleaseId ||
    manifest.packId !== sourcePackId ||
    manifest.developmentVisualPreview !== undefined ||
    manifest.curatorVisualPreview !== undefined ||
    manifest.approvedVisuals !== undefined ||
    !Array.isArray(manifest.artifacts) ||
    manifest.artifacts.length === 0
  ) {
    throw new Error(
      "The production client may package only the exact current v3 corridor world without candidate visual content.",
    );
  }

  const expectedFiles = new Set(["manifest.json"]);
  const verifiedFiles = new Map([
    ["manifest.json", Buffer.from(manifestBytes)],
  ]);
  const artifactIds = new Set();
  for (const artifact of manifest.artifacts) {
    const match =
      typeof artifact?.url === "string"
        ? artifact.url.match(ARTIFACT_PATH_PATTERN)
        : null;
    if (
      typeof artifact?.id !== "string" ||
      artifact.id.length === 0 ||
      artifactIds.has(artifact.id) ||
      !match ||
      artifact.digest !== `sha256:${match[1]}` ||
      !Number.isSafeInteger(artifact.bytes) ||
      artifact.bytes <= 0 ||
      expectedFiles.has(artifact.url)
    ) {
      throw new Error("The current v3 artifact catalogue is invalid.");
    }
    artifactIds.add(artifact.id);
    const source = path.join(packRoot, artifact.url);
    const sourceInformation = fs.lstatSync(source);
    if (!sourceInformation.isFile() || sourceInformation.isSymbolicLink()) {
      throw new Error(
        `The current v3 artifact ${artifact.id} is not a plain file.`,
      );
    }
    const bytes = fs.readFileSync(source);
    if (bytes.length !== artifact.bytes || sha256(bytes) !== match[1]) {
      throw new Error(
        `The current v3 artifact ${artifact.id} failed integrity verification.`,
      );
    }
    expectedFiles.add(artifact.url);
    verifiedFiles.set(artifact.url, Buffer.from(bytes));
  }

  const manifestSha256 = sha256(manifestBytes);
  const immutableManifestPath = `manifests/${manifestSha256}.json`;
  const immutableManifest = path.join(packRoot, immutableManifestPath);
  const immutableInformation = fs.lstatSync(immutableManifest);
  if (
    !immutableInformation.isFile() ||
    immutableInformation.isSymbolicLink() ||
    !fs.readFileSync(immutableManifest).equals(manifestBytes)
  ) {
    throw new Error(
      "The current v3 immutable manifest does not match manifest.json.",
    );
  }
  expectedFiles.add(immutableManifestPath);
  verifiedFiles.set(immutableManifestPath, Buffer.from(manifestBytes));

  const actualFiles = relativeFiles(packRoot);
  const allowedFiles = [...expectedFiles].sort();
  if (
    actualFiles.length !== allowedFiles.length ||
    actualFiles.some((filename, index) => filename !== allowedFiles[index])
  ) {
    throw new Error(
      "The current v3 pack contains files outside its manifest closure.",
    );
  }
  return { manifest, verifiedFiles };
}

function copyPlainFile(source, destination) {
  const information = fs.lstatSync(source);
  if (!information.isFile() || information.isSymbolicLink()) {
    throw new Error("Prepared client inputs must be plain files.");
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
}

function writePlainFile(destination, bytes) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes, { flag: "wx" });
}

function replacePreparedRoot({ outputRoot, stagedRoot }) {
  const parent = path.dirname(outputRoot);
  assertDirectoryPathHasNoSymlinks(parent, "Prepared client output parent");
  assertDirectoryPathHasNoSymlinks(outputRoot, "Prepared client output");
  assertDirectoryPathHasNoSymlinks(stagedRoot, "Staged client output");
  const previousRoot = resolveBelow(
    generatedRoot,
    path.join(parent, `.${path.basename(outputRoot)}.previous-${process.pid}`),
    "Previous client output",
  );
  assertDirectoryPathHasNoSymlinks(previousRoot, "Previous client output");
  if (fs.existsSync(previousRoot)) {
    fs.rmSync(previousRoot, { force: true, recursive: true });
  }
  const hadPrevious = fs.existsSync(outputRoot);
  if (hadPrevious) fs.renameSync(outputRoot, previousRoot);
  try {
    fs.renameSync(stagedRoot, outputRoot);
  } catch (error) {
    if (hadPrevious && !fs.existsSync(outputRoot)) {
      fs.renameSync(previousRoot, outputRoot);
    }
    throw error;
  }
  if (hadPrevious) {
    assertDirectoryPathHasNoSymlinks(previousRoot, "Previous client output");
    fs.rmSync(previousRoot, { force: true, recursive: true });
  }
}

/** Build a clean, allowlisted public root for the production browser bundle. */
function run({
  logger = console,
  outputRoot = clientPublicRoot,
  packSourceRoot = sourcePublicRoot,
  publicAssetRoot = staticPublicRoot,
} = {}) {
  const resolvedOutputRoot = resolveBelow(
    generatedRoot,
    outputRoot,
    "Prepared client public root",
  );
  const outputParent = path.dirname(resolvedOutputRoot);
  assertDirectoryPathHasNoSymlinks(
    outputParent,
    "Prepared client output parent",
  );
  assertDirectoryPathHasNoSymlinks(
    resolvedOutputRoot,
    "Prepared client public root",
  );
  const sourcePackRoot = path.join(packSourceRoot, "worlds", sourcePackId);
  assertPlainTree(publicAssetRoot, "Static client public assets");
  assertPlainTree(sourcePackRoot, "Base client world pack");
  const { manifest, verifiedFiles } = readExpectedManifest(sourcePackRoot);

  fs.mkdirSync(outputParent, { recursive: true });
  const stagedRoot = resolveBelow(
    generatedRoot,
    path.join(
      outputParent,
      `.${path.basename(resolvedOutputRoot)}.stage-${process.pid}`,
    ),
    "Staged client public root",
  );
  assertDirectoryPathHasNoSymlinks(stagedRoot, "Staged client public root");
  if (fs.existsSync(stagedRoot)) {
    fs.rmSync(stagedRoot, { force: true, recursive: true });
  }
  fs.mkdirSync(stagedRoot, { recursive: true });
  try {
    for (const filename of relativeFiles(publicAssetRoot)) {
      copyPlainFile(
        path.join(publicAssetRoot, filename),
        path.join(stagedRoot, filename),
      );
    }
    const stagedPackRoot = path.join(stagedRoot, "worlds", sourcePackId);
    for (const [filename, bytes] of verifiedFiles) {
      writePlainFile(path.join(stagedPackRoot, filename), bytes);
    }
    assertPlainTree(stagedRoot, "Staged client public assets");
    replacePreparedRoot({
      outputRoot: resolvedOutputRoot,
      stagedRoot,
    });
  } catch (error) {
    if (fs.existsSync(stagedRoot)) {
      assertDirectoryPathHasNoSymlinks(stagedRoot, "Failed client stage");
      fs.rmSync(stagedRoot, { force: true, recursive: true });
    }
    throw error;
  }

  logger.log(
    JSON.stringify({
      service: "client-packager",
      event: "client_public_root_prepared",
      releaseId: manifest.releaseId,
      packId: manifest.packId,
      candidateContent: false,
      output: path.relative(projectRoot, resolvedOutputRoot),
    }),
  );
  return Object.freeze({
    clientPublicRoot: resolvedOutputRoot,
    releaseId: manifest.releaseId,
    packId: manifest.packId,
  });
}

if (require.main === module) {
  try {
    run();
  } catch (error) {
    console.error(
      JSON.stringify({
        service: "client-packager",
        event: "client_public_root_failed",
        code: error.code || "client_public_root_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  }
}

module.exports = {
  clientPublicRoot,
  readExpectedManifest,
  run,
  sourcePackId,
  sourceReleaseId,
};
