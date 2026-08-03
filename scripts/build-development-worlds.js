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
const northwestJob = path.join(
  projectRoot,
  "data",
  "world",
  "nha-trang-core-v2",
  "jobs",
  "downtown-northwest-preview.json",
);
const developmentParent = path.dirname(developmentGeneratedPublicRoot);
const expectedPackIds = Object.freeze([
  "nha-trang-downtown-northwest-preview",
  "nha-trang-downtown-preview",
]);

function assertExactStagedRoot(stagedRoot, downtown, northwest) {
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
  const actualPackIds = worldEntries.map((entry) => entry.name).sort();
  if (
    worldEntries.some(
      (entry) => !entry.isDirectory() || entry.isSymbolicLink(),
    ) ||
    actualPackIds.length !== expectedPackIds.length ||
    actualPackIds.some((packId, index) => packId !== expectedPackIds[index]) ||
    downtown.manifest.packId !== "nha-trang-downtown-preview" ||
    downtown.manifest.releaseId !== "nha-trang-core-v1" ||
    northwest.manifest.packId !== "nha-trang-downtown-northwest-preview" ||
    northwest.manifest.releaseId !== "nha-trang-core-v2"
  ) {
    throw new Error(
      "Development public staging must contain exactly v1 and v2.",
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
  assertDirectoryPathHasNoSymlinks(
    previousRoot,
    "Previous development public root",
  );
  if (fs.existsSync(previousRoot)) {
    fs.rmSync(previousRoot, { force: true, recursive: true });
  }
  const hadPrevious = fs.existsSync(developmentGeneratedPublicRoot);
  if (hadPrevious) {
    fs.renameSync(developmentGeneratedPublicRoot, previousRoot);
  }
  try {
    fs.renameSync(stagedRoot, developmentGeneratedPublicRoot);
  } catch (error) {
    if (hadPrevious && !fs.existsSync(developmentGeneratedPublicRoot)) {
      fs.renameSync(previousRoot, developmentGeneratedPublicRoot);
    }
    throw error;
  }
  if (hadPrevious) {
    assertDirectoryPathHasNoSymlinks(
      previousRoot,
      "Previous development public root",
    );
    fs.rmSync(previousRoot, { force: true, recursive: true });
  }
}

/**
 * Stage the two exact packs exposed by the local development selector.
 * The v1 pack retains its code-only technical candidate; v2 remains the
 * canonical unpublished base pack unless the separate curator command is used.
 */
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
  let downtown;
  let northwest;
  try {
    downtown = await buildWorld(undefined, {
      includeDevelopmentVisualPreview: true,
      useDevelopmentOutput: true,
      outputPublicRoot: stagedRoot,
      logger,
    });
    northwest = await buildWorld(northwestJob, {
      includeDevelopmentVisualPreview: false,
      useDevelopmentOutput: true,
      outputPublicRoot: stagedRoot,
      logger,
    });
    assertExactStagedRoot(stagedRoot, downtown, northwest);
    replaceDevelopmentPublicRoot(stagedRoot);
  } catch (error) {
    if (fs.existsSync(stagedRoot)) {
      assertDirectoryPathHasNoSymlinks(
        stagedRoot,
        "Failed development public stage",
      );
      fs.rmSync(stagedRoot, { force: true, recursive: true });
    }
    throw error;
  }
  const finalDowntownRoot = path.join(
    developmentGeneratedPublicRoot,
    "worlds",
    downtown.manifest.packId,
  );
  const finalNorthwestRoot = path.join(
    developmentGeneratedPublicRoot,
    "worlds",
    northwest.manifest.packId,
  );
  logger.log(
    JSON.stringify({
      service: "world-builder",
      event: "development_world_catalogue_staged",
      packs: [
        {
          releaseId: downtown.manifest.releaseId,
          packId: downtown.manifest.packId,
        },
        {
          releaseId: northwest.manifest.releaseId,
          packId: northwest.manifest.packId,
        },
      ],
      publicationStatus: "not-published",
    }),
  );
  return Object.freeze({
    downtown: { ...downtown, packRoot: finalDowntownRoot },
    northwest: { ...northwest, packRoot: finalNorthwestRoot },
  });
}

if (require.main === module) {
  run().catch((error) => {
    console.error(
      JSON.stringify({
        service: "world-builder",
        event: "development_world_catalogue_failed",
        code: error.code || "development_world_build_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  });
}

module.exports = {
  assertExactStagedRoot,
  northwestJob,
  replaceDevelopmentPublicRoot,
  run,
};
