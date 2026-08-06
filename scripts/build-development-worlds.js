#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {
  assertDirectoryPathHasNoSymlinks,
  developmentGeneratedPublicRoot,
  resolveBelow,
  run: buildWorld,
} = require("./build-world");

const projectRoot = path.resolve(__dirname, "..");
const currentJob = path.join(
  projectRoot,
  "data",
  "world",
  "nha-trang-downtown-v3",
  "jobs",
  "downtown-corridor-preview.json",
);
const currentPackId = "nha-trang-downtown-corridor-preview";
const currentReleaseId = "nha-trang-downtown-v3";
const developmentParent = path.dirname(developmentGeneratedPublicRoot);

function assertExactStagedRoot(stagedRoot, current) {
  const expectedRootEntries = [
    ...fs.readdirSync(path.join(projectRoot, "src", "client", "public")).sort(),
    "worlds",
  ].sort();
  assertDirectoryPathHasNoSymlinks(stagedRoot, "Development public stage");
  const actualRootEntries = fs.readdirSync(stagedRoot).sort();
  if (
    actualRootEntries.length !== expectedRootEntries.length ||
    actualRootEntries.some(
      (entry, index) => entry !== expectedRootEntries[index],
    )
  ) {
    throw new Error("Development public staging contains unexpected entries.");
  }
  const worldsRoot = path.join(stagedRoot, "worlds");
  const worldEntries = fs.readdirSync(worldsRoot, { withFileTypes: true });
  if (
    worldEntries.length !== 1 ||
    !worldEntries[0].isDirectory() ||
    worldEntries[0].isSymbolicLink() ||
    worldEntries[0].name !== currentPackId ||
    current.manifest.packId !== currentPackId ||
    current.manifest.releaseId !== currentReleaseId ||
    current.manifest.developmentVisualPreview !== undefined
  ) {
    throw new Error(
      "Development staging must contain only the current v3 corridor pack.",
    );
  }
}

function replaceDevelopmentPublicRoot(stagedRoot) {
  assertDirectoryPathHasNoSymlinks(
    developmentParent,
    "Development output parent",
  );
  assertDirectoryPathHasNoSymlinks(
    developmentGeneratedPublicRoot,
    "Development public root",
  );
  assertDirectoryPathHasNoSymlinks(stagedRoot, "Development public stage");
  const previousRoot = resolveBelow(
    developmentParent,
    path.join(developmentParent, `.public.previous-${process.pid}`),
    "Previous development public root",
  );
  assertDirectoryPathHasNoSymlinks(previousRoot, "Previous development root");
  if (fs.existsSync(previousRoot)) {
    fs.rmSync(previousRoot, { force: true, recursive: true });
  }
  const hadPrevious = fs.existsSync(developmentGeneratedPublicRoot);
  if (hadPrevious) fs.renameSync(developmentGeneratedPublicRoot, previousRoot);
  try {
    fs.renameSync(stagedRoot, developmentGeneratedPublicRoot);
  } catch (error) {
    if (hadPrevious && !fs.existsSync(developmentGeneratedPublicRoot)) {
      fs.renameSync(previousRoot, developmentGeneratedPublicRoot);
    }
    throw error;
  }
  if (hadPrevious) {
    assertDirectoryPathHasNoSymlinks(previousRoot, "Previous development root");
    fs.rmSync(previousRoot, { force: true, recursive: true });
  }
}

/** Stage the single current v3 corridor world used by the local browser. */
async function run({ logger = console } = {}) {
  assertDirectoryPathHasNoSymlinks(
    developmentParent,
    "Development output parent",
  );
  fs.mkdirSync(developmentParent, { recursive: true });
  const stagedRoot = resolveBelow(
    developmentParent,
    path.join(developmentParent, `.public.stage-${process.pid}`),
    "Development public stage",
  );
  assertDirectoryPathHasNoSymlinks(stagedRoot, "Development public stage");
  if (fs.existsSync(stagedRoot)) {
    fs.rmSync(stagedRoot, { force: true, recursive: true });
  }
  try {
    const current = await buildWorld(currentJob, {
      includeDevelopmentVisualPreview: false,
      useDevelopmentOutput: true,
      outputPublicRoot: stagedRoot,
      logger,
    });
    assertExactStagedRoot(stagedRoot, current);
    replaceDevelopmentPublicRoot(stagedRoot);
    const packRoot = path.join(
      developmentGeneratedPublicRoot,
      "worlds",
      current.manifest.packId,
    );
    logger.log(
      JSON.stringify({
        service: "world-builder",
        event: "development_world_staged",
        releaseId: current.manifest.releaseId,
        packId: current.manifest.packId,
        publicationStatus: "not-published",
      }),
    );
    return Object.freeze({ current: { ...current, packRoot } });
  } catch (error) {
    if (fs.existsSync(stagedRoot)) {
      assertDirectoryPathHasNoSymlinks(stagedRoot, "Failed development stage");
      fs.rmSync(stagedRoot, { force: true, recursive: true });
    }
    throw error;
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(
      JSON.stringify({
        service: "world-builder",
        event: "development_world_build_failed",
        code: error.code || "development_world_build_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  });
}

module.exports = {
  assertExactStagedRoot,
  currentJob,
  replaceDevelopmentPublicRoot,
  run,
};
