const test = require("node:test");
const assert = require("node:assert/strict");

async function selectionModule() {
  return import("../src/client/worldSelection.mjs");
}

test("every browser mode resolves the current Nha Trang v3 corridor", async () => {
  const { CURRENT_WORLD_SELECTION, resolveWorldSelection } =
    await selectionModule();

  assert.deepEqual(CURRENT_WORLD_SELECTION, {
    key: "nha-trang",
    releaseId: "nha-trang-downtown-v3",
    packId: "nha-trang-downtown-corridor-preview",
    collisionSchemaVersion: 4,
    manifestUrl: "./worlds/nha-trang-downtown-corridor-preview/manifest.json",
  });
  assert.equal(Object.isFrozen(CURRENT_WORLD_SELECTION), true);

  for (const [mode, url] of [
    ["production", "https://vincity.test/"],
    ["development-preview", "https://vincity.test/?world=downtown"],
    ["curator-review", "https://vincity.test/?world=northwest"],
    ["development-preview", "not a URL"],
  ]) {
    assert.equal(resolveWorldSelection({ mode, url }), CURRENT_WORLD_SELECTION);
  }
});

test("only the dedicated curator build enables curator boundaries", async () => {
  const { isCuratorReviewMode } = await selectionModule();
  assert.equal(isCuratorReviewMode("curator-review"), true);
  assert.equal(isCuratorReviewMode("development-preview"), false);
  assert.equal(isCuratorReviewMode("production"), false);
});
