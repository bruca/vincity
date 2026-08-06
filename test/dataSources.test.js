const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  validateAll,
  validateBuildJobSource,
} = require("../scripts/validate-data-sources");

const jobPath = path.resolve(
  __dirname,
  "../data/world/nha-trang-core-v1/jobs/downtown-preview.json",
);
const expansionJobPath = path.resolve(
  __dirname,
  "../data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json",
);
const corridorJobPath = path.resolve(
  __dirname,
  "../data/world/nha-trang-downtown-v3/jobs/downtown-corridor-preview.json",
);

function fixtureJob() {
  return JSON.parse(fs.readFileSync(jobPath, "utf8"));
}

test("world data registry passes provenance validation", () => {
  assert.equal(validateAll(), 3);
});

test("downtown corridor stays bound to dated Geofabrik and Overture sources", () => {
  const job = JSON.parse(fs.readFileSync(corridorJobPath, "utf8"));
  const source = validateBuildJobSource(job);
  const registry = JSON.parse(
    fs.readFileSync(
      path.join(path.dirname(corridorJobPath), "..", "DATA_SOURCES.json"),
      "utf8",
    ),
  );
  const buildingSource = registry.sources.find(
    ({ sourceId }) => sourceId === "overture-buildings",
  );

  assert.equal(job.schemaVersion, 3);
  assert.equal(job.tileSizeM, 512);
  assert.deepEqual(job.bounds, [109.179, 12.193, 109.22, 12.263]);
  assert.equal(source.artifact.bytes, 6749086);
  assert.equal(
    source.artifact.sha256,
    "9bad00ef393d57570aad173dfb5c6d519e1669b7671c21e6dbb166d12e515ed5",
  );
  assert.equal(buildingSource.datasetRelease, "2026-07-22.0");
  assert.equal(buildingSource.artifact.bytes, 2158801);
  assert.equal(
    buildingSource.artifact.sha256,
    "0aeb3439d0e2cc75ff1803c1e4b49133144c67dd343219f874130293fd1d891d",
  );
});

test("world build jobs resolve to one approved source registry record", () => {
  const source = validateBuildJobSource(fixtureJob());

  assert.equal(source.sourceId, "openstreetmap-vietnam");
  assert.equal(source.review.status, "approved");
});

test("northwest preview stays bound to its separately pinned source", () => {
  const job = JSON.parse(fs.readFileSync(expansionJobPath, "utf8"));
  const source = validateBuildJobSource(job);
  const registry = JSON.parse(
    fs.readFileSync(
      path.join(path.dirname(expansionJobPath), "..", "DATA_SOURCES.json"),
      "utf8",
    ),
  );
  const buildingSource = registry.sources.find(
    ({ sourceId }) => sourceId === job.buildingSource.registrySourceId,
  );

  assert.equal(job.releaseId, "nha-trang-core-v2");
  assert.equal(job.schemaVersion, 2);
  assert.deepEqual(job.bounds, [109.1927, 12.239, 109.199, 12.2441]);
  assert.equal(
    source.artifact.sha256,
    "bf95ab601e60ba8c69da26ad2059ff82e5165205723508bea6904ea2e046bf99",
  );
  assert.equal(source.observedAt, "2026-08-03T01:33:21Z");
  assert.equal(source.license.id, "ODbL-1.0");
  assert.equal(source.review.status, "approved");
  assert.equal(buildingSource.datasetRelease, "2026-07-22.0");
  assert.equal(
    buildingSource.artifact.sha256,
    "2442d76ee489e623c0436e4c06acf29b3e495e6d49d412f19903f8357f755a28",
  );
  assert.equal(buildingSource.artifact.bytes, 202863);
  assert.equal(buildingSource.license.id, "ODbL-1.0");
  assert.equal(buildingSource.review.status, "approved");
});

test("world build jobs reject missing and unapproved registry sources", () => {
  const job = fixtureJob();
  assert.throws(
    () =>
      validateBuildJobSource({
        ...job,
        source: { ...job.source, registrySourceId: "missing-source" },
      }),
    /exactly one registered source/,
  );
  assert.throws(
    () =>
      validateBuildJobSource({
        ...job,
        source: { ...job.source, registrySourceId: "overture-maps" },
      }),
    /is not approved/,
  );
});

test("world build jobs must exactly match approved source provenance", () => {
  const job = fixtureJob();
  const mismatches = {
    path: "data/world/nha-trang-core-v1/other.json",
    sha256: "b".repeat(64),
    bytes: job.source.bytes + 1,
    license: "CC0-1.0",
    attribution: "Different attribution",
    acquiredAt: "2026-08-02T00:00:00Z",
  };

  for (const [field, value] of Object.entries(mismatches)) {
    assert.throws(
      () =>
        validateBuildJobSource({
          ...job,
          source: { ...job.source, [field]: value },
        }),
      new RegExp(`approved registry record: ${field}`),
      field,
    );
  }
});
