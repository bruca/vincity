const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const packId = "nha-trang-downtown-corridor-preview";

function relativeFiles(root) {
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath || entry.path, entry.name))
    .map((filename) => path.relative(root, filename))
    .sort();
}

test(
  "base and development world roots contain only their intended manifest closure",
  // This required integration test rebuilds and validates all 114 corridor
  // GLBs twice. Run it outside Node's source-coverage instrumentation, whose
  // object-allocation overhead turns the deterministic packaging check into a
  // runner-speed test on low-resource CI machines.
  { timeout: 420_000 },
  async () => {
    const {
      baseGeneratedPublicRoot,
      developmentGeneratedPublicRoot,
      run,
    } = require("../../scripts/build-world");
    const logger = { log() {} };

    const base = await run(undefined, { logger });
    assert.equal(
      base.packRoot,
      path.join(baseGeneratedPublicRoot, "worlds", packId),
    );
    assert.equal(base.manifest.developmentVisualPreview, undefined);
    assert.equal(
      base.manifest.artifacts.some(({ id }) =>
        id.startsWith("development-visual-"),
      ),
      false,
    );
    assert.equal(
      relativeFiles(base.packRoot).some((filename) =>
        filename.includes(".visual-"),
      ),
      false,
    );

    const persistedBaseManifest = JSON.parse(
      fs.readFileSync(path.join(base.packRoot, "manifest.json"), "utf8"),
    );
    assert.equal(persistedBaseManifest.developmentVisualPreview, undefined);
    assert.equal(
      relativeFiles(base.packRoot).some((filename) =>
        filename.includes(".visual-"),
      ),
      false,
    );

    const {
      clientPublicRoot,
      run: prepareClientPublic,
    } = require("../../scripts/prepare-client-public");
    prepareClientPublic({ logger });
    const packagedWorlds = fs
      .readdirSync(path.join(clientPublicRoot, "worlds"), {
        withFileTypes: true,
      })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    assert.deepEqual(packagedWorlds, [packId]);
    const packagedManifest = JSON.parse(
      fs.readFileSync(
        path.join(clientPublicRoot, "worlds", packId, "manifest.json"),
        "utf8",
      ),
    );
    assert.equal(packagedManifest.developmentVisualPreview, undefined);
    assert.equal(packagedManifest.curatorVisualPreview, undefined);

    const unexpectedSourceFile = path.join(base.packRoot, "candidate.glb");
    fs.writeFileSync(unexpectedSourceFile, "must not ship", "utf8");
    try {
      assert.throws(
        () => prepareClientPublic({ logger }),
        /outside its manifest closure/,
      );
    } finally {
      fs.rmSync(unexpectedSourceFile, { force: true });
    }
    assert.deepEqual(
      fs
        .readdirSync(path.join(clientPublicRoot, "worlds"), {
          withFileTypes: true,
        })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
      [packId],
    );

    const stalePackRoot = path.join(
      developmentGeneratedPublicRoot,
      "worlds",
      "stale-preview-pack",
    );
    fs.mkdirSync(stalePackRoot, { recursive: true });
    fs.writeFileSync(
      path.join(stalePackRoot, "private-candidate.glb"),
      "stale",
    );
    fs.writeFileSync(
      path.join(developmentGeneratedPublicRoot, "stale-public-file.txt"),
      "stale",
    );
    const {
      run: buildDevelopmentWorlds,
    } = require("../../scripts/build-development-worlds");
    const { current } = await buildDevelopmentWorlds({ logger });
    assert.equal(
      current.packRoot,
      path.join(
        developmentGeneratedPublicRoot,
        "worlds",
        "nha-trang-downtown-corridor-preview",
      ),
    );
    assert.equal(current.manifest.releaseId, "nha-trang-downtown-v3");
    assert.equal(current.manifest.developmentVisualPreview, undefined);
    assert.equal(fs.existsSync(stalePackRoot), false);
    assert.equal(
      fs.existsSync(
        path.join(developmentGeneratedPublicRoot, "stale-public-file.txt"),
      ),
      false,
    );
    assert.deepEqual(
      fs
        .readdirSync(path.join(developmentGeneratedPublicRoot, "worlds"), {
          withFileTypes: true,
        })
        .map((entry) => entry.name)
        .sort(),
      ["nha-trang-downtown-corridor-preview"],
    );
  },
);
