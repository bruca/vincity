const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const packId = "nha-trang-downtown-preview";

function relativeFiles(root) {
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath || entry.path, entry.name))
    .map((filename) => path.relative(root, filename))
    .sort();
}

test("world build CLI keeps the development candidate opt-in", () => {
  const {
    baseGeneratedPublicRoot,
    developmentGeneratedPublicRoot,
    generatedPublicRootForVariant,
    parseArguments,
  } = require("../scripts/build-world");

  assert.deepEqual(parseArguments([]), {
    includeDevelopmentVisualPreview: false,
    useDevelopmentOutput: false,
    jobArgument: undefined,
  });
  assert.deepEqual(parseArguments(["--development-visual-preview"]), {
    includeDevelopmentVisualPreview: true,
    useDevelopmentOutput: true,
    jobArgument: undefined,
  });
  assert.deepEqual(parseArguments(["--development-output"]), {
    includeDevelopmentVisualPreview: false,
    useDevelopmentOutput: true,
    jobArgument: undefined,
  });
  assert.equal(generatedPublicRootForVariant(false), baseGeneratedPublicRoot);
  assert.equal(
    generatedPublicRootForVariant(false, true),
    developmentGeneratedPublicRoot,
  );
  assert.notEqual(baseGeneratedPublicRoot, developmentGeneratedPublicRoot);
  assert.throws(
    () => parseArguments(["--development-visual-preview", "--unknown"]),
    /Usage:/,
  );
  assert.throws(
    () =>
      parseArguments([
        "--development-visual-preview",
        "--development-visual-preview",
      ]),
    /only once/,
  );
  assert.throws(
    () =>
      parseArguments(["--development-output", "--development-visual-preview"]),
    /cannot be combined/,
  );
});

test("generated output cleanup rejects symlinked directories", (t) => {
  const {
    assertDirectoryPathHasNoSymlinks,
  } = require("../scripts/build-world");
  const generatedRoot = path.join(projectRoot, "data", "generated");
  fs.mkdirSync(generatedRoot, { recursive: true });
  const temporaryRoot = fs.mkdtempSync(
    path.join(generatedRoot, ".packaging-symlink-test-"),
  );
  t.after(() => fs.rmSync(temporaryRoot, { force: true, recursive: true }));
  const target = path.join(temporaryRoot, "target");
  const link = path.join(temporaryRoot, "linked-worlds");
  fs.mkdirSync(target);
  fs.symlinkSync(target, link, "dir");

  assert.throws(
    () => assertDirectoryPathHasNoSymlinks(link, "Test generated root"),
    (error) => error.code === "unsafe_generated_output_path",
  );
});

test("client packaging refuses a symlinked destination parent without touching its target", (t) => {
  const {
    run: prepareClientPublic,
  } = require("../scripts/prepare-client-public");
  const generatedRoot = path.join(projectRoot, "data", "generated");
  fs.mkdirSync(generatedRoot, { recursive: true });
  const outsideRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-client-public-outside-"),
  );
  const sentinel = path.join(outsideRoot, "sentinel.txt");
  fs.writeFileSync(sentinel, "must survive", "utf8");
  const linkedParent = path.join(
    generatedRoot,
    `.client-public-link-${process.pid}`,
  );
  fs.symlinkSync(outsideRoot, linkedParent, "dir");
  t.after(() => {
    fs.unlinkSync(linkedParent);
    fs.rmSync(outsideRoot, { force: true, recursive: true });
  });

  assert.throws(
    () =>
      prepareClientPublic({
        outputRoot: path.join(linkedParent, "public"),
        logger: { log() {} },
      }),
    /symbolic links/,
  );
  assert.equal(fs.readFileSync(sentinel, "utf8"), "must survive");
});

test(
  "base and development world roots contain only their intended manifest closure",
  { timeout: 30_000 },
  async () => {
    const {
      baseGeneratedPublicRoot,
      developmentGeneratedPublicRoot,
      run,
    } = require("../scripts/build-world");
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

    const development = await run(undefined, {
      includeDevelopmentVisualPreview: true,
      logger,
    });
    assert.equal(
      development.packRoot,
      path.join(developmentGeneratedPublicRoot, "worlds", packId),
    );
    assert.deepEqual(development.manifest.developmentVisualPreview, {
      schemaVersion: 1,
      developmentOnly: true,
      reviewStatus: "pending",
      publicationStatus: "not-published",
      catalogueArtifactId: "development-visual-catalogue",
    });
    assert.equal(
      relativeFiles(development.packRoot).some((filename) =>
        filename.endsWith(".visual-catalogue.json"),
      ),
      true,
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
    } = require("../scripts/prepare-client-public");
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
    } = require("../scripts/build-development-worlds");
    const { downtown, northwest } = await buildDevelopmentWorlds({ logger });
    assert.equal(
      northwest.packRoot,
      path.join(
        developmentGeneratedPublicRoot,
        "worlds",
        "nha-trang-downtown-northwest-preview",
      ),
    );
    assert.equal(northwest.manifest.releaseId, "nha-trang-core-v2");
    assert.equal(northwest.manifest.developmentVisualPreview, undefined);
    assert.equal(
      downtown.manifest.developmentVisualPreview.developmentOnly,
      true,
    );
    assert.equal(fs.existsSync(development.packRoot), true);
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
      ["nha-trang-downtown-northwest-preview", packId],
    );
  },
);
