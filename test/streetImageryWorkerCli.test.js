const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  allowlistedWorldJobPaths,
  defaultWorldJobPath,
  loadCurrentWorldPack,
  loadWorldPack,
  parseArguments,
  publicFailure,
  resolveWorldJobPath,
  run,
  successOutput,
  utcTimestamp,
} = require("../scripts/run-street-imagery-worker");

const projectRoot = path.resolve(__dirname, "..");
const relativeExpansionWorldJob = path.join(
  "data",
  "world",
  "nha-trang-core-v2",
  "jobs",
  "downtown-northwest-preview.json",
);

test("street-imagery worker loads the exact checked-in downtown world inputs", async () => {
  const worldPack = await loadCurrentWorldPack();

  assert.equal(worldPack.manifest.releaseId, "nha-trang-core-v1");
  assert.equal(worldPack.manifest.packId, "nha-trang-downtown-preview");
  assert.equal(worldPack.manifest.bounds.crs, "EPSG:4326");
  assert.deepEqual(
    worldPack.manifest.bounds.values,
    [109.195, 12.239, 109.199, 12.2425],
  );
  assert.ok(
    worldPack.manifest.artifacts.some(({ id }) => id === "semantic-scene"),
  );
});

test("street-imagery worker accepts one explicit allowlisted world job", async () => {
  assert.equal(parseArguments([]), undefined);
  assert.equal(
    parseArguments([relativeExpansionWorldJob]),
    relativeExpansionWorldJob,
  );
  assert.equal(
    resolveWorldJobPath(relativeExpansionWorldJob),
    path.join(projectRoot, relativeExpansionWorldJob),
  );
  assert.ok(allowlistedWorldJobPaths().includes(defaultWorldJobPath));

  const worldPack = await loadWorldPack(relativeExpansionWorldJob);
  assert.equal(worldPack.manifest.releaseId, "nha-trang-core-v2");
  assert.equal(
    worldPack.manifest.packId,
    "nha-trang-downtown-northwest-preview",
  );
  assert.deepEqual(
    worldPack.manifest.bounds.values,
    [109.1927, 12.239, 109.199, 12.2441],
  );

  const semanticDescriptor = worldPack.manifest.artifacts.find(
    ({ id }) => id === "semantic-scene",
  );
  const semanticAsset = worldPack.assets.find(
    ({ path: assetPath }) => assetPath === semanticDescriptor.url,
  );
  const semanticScene = JSON.parse(semanticAsset.bytes.toString("utf8"));
  const featureCounts = semanticScene.features.reduce((counts, feature) => {
    counts[feature.kind] = (counts[feature.kind] || 0) + 1;
    return counts;
  }, {});
  assert.deepEqual(featureCounts, {
    beach: 1,
    building: 392,
    "green-space": 4,
    place: 157,
    road: 91,
  });
  const roadNames = new Set(
    semanticScene.features
      .filter(({ kind }) => kind === "road")
      .map(({ properties }) => properties.name)
      .filter(Boolean),
  );
  assert.ok(roadNames.has("Nguyễn Thiện Thuật"));
  assert.ok(roadNames.has("Trần Phú"));

  const { matchStreetImageryToBuildings } =
    await import("../src/world/acquisition/streetImageryMatching.mjs");
  const match = matchStreetImageryToBuildings({
    semanticScene,
    observations: [
      {
        itemId: "2628689702",
        position: {
          crs: "EPSG:4326",
          longitude: 109.193455,
          latitude: 12.243432,
        },
        headingDeg: 308.93,
        fieldOfViewDeg: 360,
      },
    ],
  });
  assert.equal(match.assignments.length, 1);
  assert.equal(
    match.assignments[0].featureId,
    "overture-d1b159f3-65aa-4b15-8f4a-94338be7ffc6-building",
  );
  assert.equal(match.assignments[0].distanceM, 7.287);
});

test("street-imagery run composes the selected job without disclosing its paths", async () => {
  const logs = [];
  const output = await run({
    worldJobArgument: relativeExpansionWorldJob,
    quarantine: {},
    batchRunner: async ({ worldPack, observedAt }) => ({
      status: "no-licensed-imagery-match",
      worldReleaseId: worldPack.manifest.releaseId,
      packId: worldPack.manifest.packId,
      providerId: "kartaview",
      observedAt,
      coverage: {
        queriedItems: 0,
        admittedItems: 0,
        matchedBuildings: 0,
        attemptedCandidates: 0,
        quarantinedCandidates: 0,
        failedCandidates: 0,
      },
      candidates: [],
      failures: [],
      approval: "not-granted",
      publication: "not-published",
    }),
    clock: () => new Date("2026-08-02T13:00:00Z"),
    logger: { log: (line) => logs.push(line) },
  });

  assert.equal(output.worldReleaseId, "nha-trang-core-v2");
  assert.equal(output.packId, "nha-trang-downtown-northwest-preview");
  assert.deepEqual(logs, [JSON.stringify(output)]);
  const serialized = JSON.stringify(output);
  assert.equal(serialized.includes(relativeExpansionWorldJob), false);
  assert.equal(
    serialized.includes("downtown-northwest-2026-08-03.overpass.json"),
    false,
  );
});

test("street-imagery world-job selector rejects traversal and arbitrary files", () => {
  assert.throws(
    () =>
      resolveWorldJobPath(
        "data/world/nha-trang-core-v1/jobs/../../../package.json",
      ),
    { code: "unsafe_street_imagery_world_job" },
  );
  assert.throws(
    () => resolveWorldJobPath("data/world/nha-trang-core-v1/DATA_SOURCES.json"),
    { code: "unsafe_street_imagery_world_job" },
  );
  assert.throws(() => parseArguments(["one.json", "two.json"]), {
    code: "invalid_street_imagery_arguments",
  });
  assert.throws(() => parseArguments(["--world-job=one.json"]), {
    code: "invalid_street_imagery_arguments",
  });
});

test("street-imagery world-job selector rejects linked jobs", (t) => {
  const linkedJobPath = path.join(
    path.dirname(defaultWorldJobPath),
    `linked-job-${process.pid}.json`,
  );
  fs.symlinkSync(path.join(projectRoot, "package.json"), linkedJobPath);
  t.after(() => fs.rmSync(linkedJobPath, { force: true }));

  assert.throws(() => resolveWorldJobPath(linkedJobPath), {
    code: "unsafe_street_imagery_world_job",
  });
  assert.equal(allowlistedWorldJobPaths().includes(linkedJobPath), false);
});

test("street-imagery world jobs stay bound to their release and registry", async (t) => {
  const jobsRoot = path.dirname(defaultWorldJobPath);
  const releaseMismatchPath = path.join(
    jobsRoot,
    `release-mismatch-${process.pid}.json`,
  );
  const sourceMismatchPath = path.join(
    jobsRoot,
    `source-mismatch-${process.pid}.json`,
  );
  const fixture = JSON.parse(fs.readFileSync(defaultWorldJobPath, "utf8"));
  fs.writeFileSync(
    releaseMismatchPath,
    `${JSON.stringify({ ...fixture, releaseId: "nha-trang-other-v1" })}\n`,
    { flag: "wx" },
  );
  fs.writeFileSync(
    sourceMismatchPath,
    `${JSON.stringify({
      ...fixture,
      source: {
        ...fixture.source,
        path: "data/world/nha-trang-core-v1/DATA_SOURCES.json",
      },
    })}\n`,
    { flag: "wx" },
  );
  t.after(() => {
    fs.rmSync(releaseMismatchPath, { force: true });
    fs.rmSync(sourceMismatchPath, { force: true });
  });

  await assert.rejects(loadWorldPack(releaseMismatchPath), {
    code: "street_imagery_world_job_release_mismatch",
  });
  await assert.rejects(
    loadWorldPack(sourceMismatchPath),
    /approved registry record: path/,
  );
});

test("current downtown KartaView no-match is a successful private no-op", async () => {
  const worldPack = await loadCurrentWorldPack();
  const requested = [];
  const fetchImpl = async (url, options) => {
    requested.push({ url: new URL(url), options });
    const body = JSON.stringify({ status: { apiCode: 601 }, result: null });
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(body)),
      },
    });
  };
  const logs = [];
  const output = await run({
    worldPack,
    fetchImpl,
    quarantine: {
      putCandidate() {
        throw new Error("No-match discovery must not write quarantine data.");
      },
    },
    clock: () => new Date("2026-08-02T12:34:56.789Z"),
    logger: { log: (line) => logs.push(line) },
  });

  assert.equal(requested.length, 1);
  assert.equal(requested[0].url.origin, "https://api.openstreetcam.org");
  assert.equal(requested[0].url.searchParams.get("lat"), "12.2407500");
  assert.equal(requested[0].url.searchParams.get("lng"), "109.1970000");
  assert.deepEqual(requested[0].options, {
    method: "GET",
    headers: { accept: "application/json" },
    redirect: "error",
  });
  assert.equal(output.outcome, "success");
  assert.equal(output.status, "no-licensed-imagery-match");
  assert.equal(output.observedAt, "2026-08-02T12:34:56Z");
  assert.deepEqual(output.coverage, {
    queriedItems: 0,
    admittedItems: 0,
    matchedBuildings: 0,
    attemptedCandidates: 0,
    quarantinedCandidates: 0,
    failedCandidates: 0,
  });
  assert.deepEqual(output.candidates, []);
  assert.deepEqual(output.failures, []);
  assert.equal(output.approvalStatus, "not-granted");
  assert.equal(output.publicationStatus, "not-published");
  assert.deepEqual(logs, [JSON.stringify(output)]);

  const serialized = JSON.stringify(output);
  assert.equal(serialized.includes("https://"), false);
  assert.equal(serialized.includes("assetUrl"), false);
  assert.equal(serialized.includes('"bytes"'), false);
});

test("street-imagery operator output strips provider URLs and source bytes", () => {
  const result = {
    status: "candidates-quarantined",
    worldReleaseId: "nha-trang-core-v1",
    packId: "nha-trang-downtown-preview",
    providerId: "kartaview",
    observedAt: "2026-08-02T12:34:56Z",
    coverage: {
      queriedItems: 1,
      admittedItems: 1,
      matchedBuildings: 1,
      attemptedCandidates: 1,
      quarantinedCandidates: 1,
      failedCandidates: 0,
    },
    candidates: [
      {
        status: "quarantined",
        binding: {
          featureId: "osm-way-1-building",
          observationId: "kartaview-observation-123",
          forbiddenUrl: "https://cdn.kartaview.org/private.jpg",
        },
        candidate: {
          candidateId: "licensed-building-candidate-example",
          artifact: {
            sha256: "a".repeat(64),
            bytes: 1234,
            forbiddenUrl: "https://example.invalid/candidate.glb",
          },
          quarantine: { quarantineId: `foundry-${"b".repeat(64)}` },
          rawSourceBytes: Buffer.from("private-source"),
        },
      },
    ],
    failures: [],
    approval: "not-granted",
    publication: "not-published",
  };

  const output = successOutput(result);
  assert.equal(output.outcome, "success");
  assert.deepEqual(output.candidates, [
    {
      featureId: "osm-way-1-building",
      observationId: "kartaview-observation-123",
      candidateId: "licensed-building-candidate-example",
      artifactSha256: "a".repeat(64),
      quarantineId: `foundry-${"b".repeat(64)}`,
      status: "quarantined",
    },
  ]);
  const serialized = JSON.stringify(output);
  assert.equal(serialized.includes("https://"), false);
  assert.equal(serialized.includes("private-source"), false);
  assert.equal(serialized.includes('"bytes"'), false);
});

test("street-imagery CLI failure and clock handling do not leak diagnostics", () => {
  assert.equal(
    utcTimestamp(() => "2026-08-02T12:34:56.999Z"),
    "2026-08-02T12:34:56Z",
  );
  assert.throws(
    () => utcTimestamp(() => "not-a-time"),
    (error) => error.code === "invalid_street_imagery_clock",
  );

  const output = publicFailure(
    new Error(
      "private URL https://cdn.kartaview.org/example.jpg and raw bytes",
    ),
  );
  assert.equal(output.code, "street_imagery_worker_failed");
  assert.equal(JSON.stringify(output).includes("https://"), false);
  assert.equal(JSON.stringify(output).includes("raw bytes"), false);
});
