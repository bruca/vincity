const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");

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
