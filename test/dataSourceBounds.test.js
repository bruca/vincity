const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  validateBuildJobSource,
  validateRegistry,
} = require("../scripts/validate-data-sources");

const registryPath = path.resolve(
  __dirname,
  "../data/world/nha-trang-core-v1/DATA_SOURCES.json",
);
const jobPath = path.resolve(
  __dirname,
  "../data/world/nha-trang-core-v1/jobs/downtown-preview.json",
);

function fixture(pathname) {
  return JSON.parse(fs.readFileSync(pathname, "utf8"));
}

function validateRegistryMutation(t, mutate) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-data-source-bounds-"),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "DATA_SOURCES.json");
  const registry = fixture(registryPath);
  mutate(registry);
  fs.writeFileSync(file, `${JSON.stringify(registry)}\n`);
  return () => validateRegistry(file);
}

function validateRegistryBounds(t, bounds) {
  return validateRegistryMutation(t, (registry) => {
    registry.bounds.values = bounds;
  });
}

test("source registries reject non-finite EPSG:4326 bbox values", (t) => {
  assert.throws(
    validateRegistryBounds(t, [109.185, 12.225, null, 12.255]),
    /must contain four finite numbers/,
  );
});

test("source registries reject out-of-range EPSG:4326 bbox values", (t) => {
  const outOfRangeBounds = [
    [[-180.01, 12.225, 109.21, 12.255], /longitudes must be within/],
    [[109.185, 12.225, 180.01, 12.255], /longitudes must be within/],
    [[109.185, -90.01, 109.21, 12.255], /latitudes must be within/],
    [[109.185, 12.225, 109.21, 90.01], /latitudes must be within/],
  ];

  for (const [bounds, error] of outOfRangeBounds) {
    assert.throws(validateRegistryBounds(t, bounds), error);
  }
});

test("source registries reject unordered EPSG:4326 bbox values", (t) => {
  assert.throws(
    validateRegistryBounds(t, [109.21, 12.225, 109.185, 12.255]),
    /west < east and south < north/,
  );
  assert.throws(
    validateRegistryBounds(t, [109.185, 12.255, 109.21, 12.225]),
    /west < east and south < north/,
  );
});

test("approved sources require valid artifact coverage metadata", (t) => {
  assert.throws(
    validateRegistryMutation(t, (registry) => {
      delete registry.sources[0].artifact.bounds;
    }),
    /must label approved artifact bounds as an EPSG:4326 bbox/,
  );
  assert.throws(
    validateRegistryMutation(t, (registry) => {
      registry.sources[0].artifact.bounds.values = [
        109.21, 12.239, 109.195, 12.2425,
      ];
    }),
    /artifact bounds must have west < east and south < north/,
  );
  assert.throws(
    validateRegistryMutation(t, (registry) => {
      registry.sources[0].artifact.bounds.values = [
        109.18, 12.239, 109.199, 12.2425,
      ];
    }),
    /approved artifact bounds must be contained within the release registry bounds/,
  );
});

test("world build jobs reject malformed EPSG:4326 bounds", () => {
  const job = fixture(jobPath);
  const malformedBounds = [
    [109.195, 12.239, "109.199", 12.2425],
    [-180.01, 12.239, 109.199, 12.2425],
    [109.195, -90.01, 109.199, 12.2425],
    [109.199, 12.239, 109.195, 12.2425],
    [109.195, 12.2425, 109.199, 12.239],
  ];

  for (const bounds of malformedBounds) {
    assert.throws(
      () => validateBuildJobSource({ ...job, bounds }),
      /World build nha-trang-downtown-preview-build bounds/,
    );
  }
});

test("world build jobs must remain inside their release registry bounds", () => {
  const job = fixture(jobPath);
  const outsideBounds = [
    [109.1849, 12.239, 109.199, 12.2425],
    [109.195, 12.2249, 109.199, 12.2425],
    [109.195, 12.239, 109.2101, 12.2425],
    [109.195, 12.239, 109.199, 12.2551],
  ];

  for (const bounds of outsideBounds) {
    assert.throws(
      () => validateBuildJobSource({ ...job, bounds }),
      /must be contained within the EPSG:4326 registry bounds/,
    );
  }
});

test("world build jobs must remain inside their approved source artifact bounds", () => {
  const job = fixture(jobPath);
  const outsideArtifactBounds = [
    [109.1949, 12.239, 109.199, 12.2425],
    [109.195, 12.2389, 109.199, 12.2425],
    [109.195, 12.239, 109.1991, 12.2425],
    [109.195, 12.239, 109.199, 12.2426],
  ];

  for (const bounds of outsideArtifactBounds) {
    assert.throws(
      () => validateBuildJobSource({ ...job, bounds }),
      /must be contained within approved source artifact bounds/,
    );
  }
});

test("world build jobs accept bounds equal to approved artifact bounds", () => {
  const job = fixture(jobPath);
  const registry = fixture(registryPath);
  const source = registry.sources.find(
    ({ sourceId }) => sourceId === job.source.registrySourceId,
  );

  const validatedSource = validateBuildJobSource({
    ...job,
    bounds: source.artifact.bounds.values,
  });

  assert.equal(validatedSource.sourceId, job.source.registrySourceId);
});
