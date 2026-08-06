const test = require("node:test");
const assert = require("node:assert/strict");

function worldRelease(overrides = {}) {
  return {
    id: "test-world",
    version: "1.0.0",
    status: "planned",
    storageCrs: "EPSG:4326",
    gameplayCrs: "EPSG:32649",
    center: { crs: "EPSG:4326", longitude: 1.5, latitude: 1.5 },
    bounds: [1, 1, 2, 2],
    sources: [
      {
        id: "test-source",
        license: "ODbL-1.0",
        url: "https://example.test/source",
        attribution: "Test contributors",
      },
    ],
    artifacts: [],
    ...overrides,
  };
}

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("the pinned Nha Trang core release records its review contract", async () => {
  const { NHA_TRANG_CORE_RELEASE } =
    await import("../src/world/releases/nhaTrangCore.mjs");
  assert.deepEqual(
    NHA_TRANG_CORE_RELEASE.bounds,
    [109.1927, 12.239, 109.199, 12.2441],
  );
  assert.equal(NHA_TRANG_CORE_RELEASE.gameplayCrs, "EPSG:32649");
  assert.equal(NHA_TRANG_CORE_RELEASE.status, "planned");
  assert.deepEqual(
    NHA_TRANG_CORE_RELEASE.sources.map(({ id }) => id),
    ["openstreetmap-vietnam", "overture-buildings"],
  );
  assert.ok(
    NHA_TRANG_CORE_RELEASE.sources.every(({ attribution }) => attribution),
  );
});

test("the Nha Trang downtown release records corridor bounds and provenance", async () => {
  const { NHA_TRANG_DOWNTOWN_RELEASE } =
    await import("../src/world/releases/nhaTrangDowntown.mjs");
  assert.deepEqual(
    NHA_TRANG_DOWNTOWN_RELEASE.bounds,
    [109.179, 12.193, 109.22, 12.263],
  );
  assert.equal(NHA_TRANG_DOWNTOWN_RELEASE.gameplayCrs, "EPSG:32649");
  assert.equal(NHA_TRANG_DOWNTOWN_RELEASE.status, "planned");
  assert.deepEqual(
    NHA_TRANG_DOWNTOWN_RELEASE.sources.map(({ id }) => id),
    ["openstreetmap-vietnam", "overture-buildings"],
  );
  assert.ok(
    NHA_TRANG_DOWNTOWN_RELEASE.sources.every(({ attribution }) => attribution),
  );
  assert.match(
    NHA_TRANG_DOWNTOWN_RELEASE.limitations.join(" "),
    /outer-only multipolygons/,
  );
});

test("published releases require immutable, licensed artifacts", async () => {
  const { defineWorldRelease } = await import("../src/world/worldRelease.mjs");
  const base = worldRelease();
  assert.throws(
    () => defineWorldRelease({ ...base, status: "published" }),
    /immutable artifacts/,
  );
  assert.throws(
    () =>
      defineWorldRelease({
        ...base,
        status: "planned",
        sources: [{ ...base.sources[0], license: "unknown" }],
      }),
    /unreviewed license/,
  );
});

test("world releases reject invalid status and coordinate contracts", async () => {
  const { defineWorldRelease } = await import("../src/world/worldRelease.mjs");
  assertContractError(
    () => defineWorldRelease(worldRelease({ status: "retired" })),
    "invalid_release_status",
  );
  for (const overrides of [
    { storageCrs: "EPSG:3857" },
    { gameplayCrs: "EPSG:4326" },
    { center: { crs: "EPSG:3857", longitude: 1.5, latitude: 1.5 } },
  ]) {
    assertContractError(
      () => defineWorldRelease(worldRelease(overrides)),
      "invalid_coordinate_system",
    );
  }

  for (const [center, code] of [
    [{ crs: "EPSG:4326", longitude: "east", latitude: 1.5 }, "invalid_bounds"],
    [
      {
        crs: "EPSG:4326",
        longitude: Number.POSITIVE_INFINITY,
        latitude: 1.5,
      },
      "non_serializable_value",
    ],
    [{ crs: "EPSG:4326", longitude: -181, latitude: 1.5 }, "invalid_bounds"],
    [{ crs: "EPSG:4326", longitude: 181, latitude: 1.5 }, "invalid_bounds"],
  ]) {
    assertContractError(
      () => defineWorldRelease(worldRelease({ center })),
      code,
    );
  }
});

test("world releases reject malformed or inverted bounds", async () => {
  const { defineWorldRelease } = await import("../src/world/worldRelease.mjs");
  for (const bounds of [null, [1, 1, 2], [-181, 1, 2, 2], [1, -91, 2, 2]]) {
    assertContractError(
      () => defineWorldRelease(worldRelease({ bounds })),
      "invalid_bounds",
    );
  }
  assertContractError(
    () => defineWorldRelease(worldRelease({ bounds: [2, 1, 1, 2] })),
    "invalid_bounds",
  );
  assertContractError(
    () => defineWorldRelease(worldRelease({ bounds: [1, 2, 2, 1] })),
    "invalid_bounds",
  );
});

test("world releases require unique licensed source provenance", async () => {
  const { defineWorldRelease } = await import("../src/world/worldRelease.mjs");
  assertContractError(
    () => defineWorldRelease(worldRelease({ sources: null })),
    "missing_sources",
  );
  assertContractError(
    () => defineWorldRelease(worldRelease({ sources: [] })),
    "missing_sources",
  );

  const source = worldRelease().sources[0];
  assertContractError(
    () => defineWorldRelease(worldRelease({ sources: [source, source] })),
    "duplicate_source",
  );
  assertContractError(
    () =>
      defineWorldRelease(
        worldRelease({ sources: [{ ...source, url: "http://example.test" }] }),
      ),
    "incomplete_source_provenance",
  );
  assertContractError(
    () =>
      defineWorldRelease(
        worldRelease({ sources: [{ ...source, attribution: "  " }] }),
      ),
    "incomplete_source_provenance",
  );
});

test("world release artifacts are validated and deeply frozen", async () => {
  const { defineWorldRelease } = await import("../src/world/worldRelease.mjs");
  assertContractError(
    () => defineWorldRelease(worldRelease({ artifacts: null })),
    "invalid_artifacts",
  );
  assertContractError(
    () =>
      defineWorldRelease(
        worldRelease({
          artifacts: [{ id: "overview", digest: "sha256:not-a-digest" }],
        }),
      ),
    "invalid_artifact_digest",
  );

  const release = defineWorldRelease(
    worldRelease({
      status: "published",
      artifacts: [{ id: "overview", digest: `sha256:${"a".repeat(64)}` }],
    }),
  );
  assert.equal(Object.isFrozen(release), true);
  assert.equal(Object.isFrozen(release.sources), true);
  assert.equal(Object.isFrozen(release.artifacts[0]), true);
});
