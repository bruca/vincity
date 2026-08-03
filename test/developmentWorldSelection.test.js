const test = require("node:test");
const assert = require("node:assert/strict");

async function selectionModule() {
  return import("../src/client/developmentWorldSelection.mjs");
}

test("development world selection defaults to the supported downtown pack", async () => {
  const { resolveDevelopmentWorldSelection } = await selectionModule();

  assert.deepEqual(
    resolveDevelopmentWorldSelection({
      mode: "development-preview",
      url: "https://vincity.test/",
    }),
    {
      key: "downtown",
      releaseId: "nha-trang-core-v1",
      packId: "nha-trang-downtown-preview",
      manifestUrl: "./worlds/nha-trang-downtown-preview/manifest.json",
      temporary: false,
    },
  );
});

test("development world selection admits the exact northwest preview", async () => {
  const { resolveDevelopmentWorldSelection } = await selectionModule();

  const selected = resolveDevelopmentWorldSelection({
    mode: "development-preview",
    url: "https://vincity.test/game/?world=northwest",
  });

  assert.equal(selected.key, "northwest");
  assert.equal(selected.releaseId, "nha-trang-core-v2");
  assert.equal(selected.packId, "nha-trang-downtown-northwest-preview");
  assert.equal(
    selected.manifestUrl,
    "./worlds/nha-trang-downtown-northwest-preview/manifest.json",
  );
  assert.equal(selected.temporary, true);
  assert.equal(Object.isFrozen(selected), true);
});

test("unknown, repeated, and malformed development selections fail closed", async () => {
  const { resolveDevelopmentWorldSelection } = await selectionModule();

  for (const url of [
    "https://vincity.test/?world=https://attacker.invalid/manifest.json",
    "https://vincity.test/?world=northwest&world=downtown",
    "not a URL",
  ]) {
    assert.equal(
      resolveDevelopmentWorldSelection({
        mode: "development-preview",
        url,
      }).key,
      "downtown",
    );
  }
});

test("production mode ignores the development selection query", async () => {
  const {
    isDevelopmentWorldSelectionEnabled,
    resolveDevelopmentWorldSelection,
  } = await selectionModule();

  assert.equal(isDevelopmentWorldSelectionEnabled("development-preview"), true);
  assert.equal(isDevelopmentWorldSelectionEnabled("production"), false);
  assert.equal(
    resolveDevelopmentWorldSelection({
      mode: "production",
      url: "https://vincity.test/?world=northwest",
    }).key,
    "downtown",
  );
});

test("curator review is pinned to the temporary v2 pack without URL authority", async () => {
  const { isCuratorReviewMode, resolveDevelopmentWorldSelection } =
    await selectionModule();

  assert.equal(isCuratorReviewMode("curator-review"), true);
  assert.equal(isCuratorReviewMode("production"), false);
  for (const url of [
    "https://vincity.test/",
    "https://vincity.test/?world=downtown",
    "https://vincity.test/?world=https://attacker.invalid/manifest.json",
    "not a URL",
  ]) {
    const selected = resolveDevelopmentWorldSelection({
      mode: "curator-review",
      url,
    });
    assert.equal(selected.key, "northwest");
    assert.equal(selected.releaseId, "nha-trang-core-v2");
    assert.equal(selected.packId, "nha-trang-downtown-northwest-preview");
    assert.equal(selected.temporary, true);
  }
});
