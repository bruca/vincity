const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function stableJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

const TEST_PROVIDER_MANIFEST = Object.freeze({
  schemaVersion: 1,
  providerId: "vincity-test-provider",
  enabled: true,
  audit: {
    status: "approved",
    decisionId: "test-provider-decision",
    reviewerId: "vincity-test-maintainers",
    reviewedAt: "2026-08-02T00:00:00Z",
  },
  generator: {
    kind: "procedural",
    modelId: null,
    version: "1.0.0",
  },
  supplyChain: {
    codeRevision: `sha256:${"d".repeat(64)}`,
    checkpointSha256: null,
    checkpointLicenseId: null,
    dependencyLockSha256: null,
    sbomSha256: null,
  },
  execution: {
    kind: "in-process",
    networkAccess: false,
    shellAccess: false,
    maxDurationMs: 5_000,
  },
  output: {
    artifactKind: "asset-candidate",
    mediaType: "model/gltf-binary",
    maxBytes: 64 * 1024 * 1024,
    license: {
      id: "project-original",
      rightsReviewed: true,
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
    },
  },
});
const TEST_PROVIDER_MANIFEST_SHA256 = sha256(
  stableJson(TEST_PROVIDER_MANIFEST),
);

function quarantineInput(bytes, overrides = {}) {
  return {
    schemaVersion: 1,
    jobId: "foundry-storage-test-job",
    candidateId: "foundry-storage-test-candidate",
    requestId: "foundry-storage-test-request",
    artifact: {
      artifactKind: "asset-candidate",
      mediaType: "model/gltf-binary",
      sha256: sha256(bytes),
      bytes,
    },
    provenance: {
      providerManifestSha256: TEST_PROVIDER_MANIFEST_SHA256,
      providerManifest: JSON.parse(JSON.stringify(TEST_PROVIDER_MANIFEST)),
      generator: {
        kind: "procedural",
        providerId: "vincity-test-provider",
        modelId: null,
        version: "1.0.0",
      },
      promptOrRecipeSha256: "b".repeat(64),
      inputRights: [
        {
          inputId: "synthetic-test-input",
          sha256: "c".repeat(64),
          rightsBasis: "synthetic",
          licenseId: "project-original",
          rightsReviewed: true,
          generatorUseAllowed: true,
        },
      ],
      seed: "foundry-storage-test-seed",
    },
    ...overrides,
  };
}

test("filesystem quarantine writes private content-addressed objects without overwriting", async (t) => {
  const { createFilesystemFoundryQuarantine } =
    await import("../src/world/storage/filesystemFoundryQuarantine.mjs");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-foundry-quarantine-"),
  );
  t.after(() => fs.rmSync(temporary, { force: true, recursive: true }));
  const rootDirectory = path.join(temporary, "quarantine");
  const bytes = Buffer.from("deterministic-private-foundry-artifact", "utf8");
  const input = quarantineInput(bytes);
  const quarantine = createFilesystemFoundryQuarantine({ rootDirectory });

  const first = await quarantine.putCandidate(input);
  bytes.fill(0);
  const artifactPath = path.join(
    rootDirectory,
    "objects",
    first.sha256.slice(0, 2),
    first.sha256,
  );
  const recordSha256 = first.quarantineId.slice("foundry-".length);
  const recordPath = path.join(
    rootDirectory,
    "records",
    recordSha256.slice(0, 2),
    recordSha256,
  );
  assert.deepEqual(Object.keys(first).sort(), [
    "bytes",
    "quarantineId",
    "schemaVersion",
    "sha256",
  ]);
  assert.equal(first.schemaVersion, 1);
  assert.equal(
    first.sha256,
    sha256(Buffer.from("deterministic-private-foundry-artifact")),
  );
  assert.deepEqual(
    fs.readFileSync(artifactPath),
    Buffer.from("deterministic-private-foundry-artifact"),
  );
  const record = JSON.parse(fs.readFileSync(recordPath, "utf8"));
  assert.equal(record.artifact.sha256, first.sha256);
  assert.equal(record.artifact.bytes, first.bytes);
  assert.equal(record.provenance.seed, "foundry-storage-test-seed");
  assert.equal(JSON.stringify(record).includes(rootDirectory), false);

  const retryBytes = Buffer.from("deterministic-private-foundry-artifact");
  const retry = await quarantine.putCandidate(quarantineInput(retryBytes));
  assert.deepEqual(retry, first);

  fs.writeFileSync(artifactPath, Buffer.alloc(first.bytes, 0x78));
  await assert.rejects(
    quarantine.putCandidate(quarantineInput(retryBytes)),
    (error) => error.code === "quarantine_object_conflict",
  );
});

test("filesystem quarantine rejects receipt mismatches and symlink escapes", async (t) => {
  const { createFilesystemFoundryQuarantine } =
    await import("../src/world/storage/filesystemFoundryQuarantine.mjs");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-foundry-quarantine-safety-"),
  );
  t.after(() => fs.rmSync(temporary, { force: true, recursive: true }));
  const rootDirectory = path.join(temporary, "quarantine");
  const outsideDirectory = path.join(temporary, "outside");
  fs.mkdirSync(rootDirectory, { mode: 0o700, recursive: true });
  fs.mkdirSync(outsideDirectory, { recursive: true });
  const quarantine = createFilesystemFoundryQuarantine({ rootDirectory });
  const bytes = Buffer.from("bounded-artifact");
  const mismatch = quarantineInput(bytes);
  mismatch.artifact.sha256 = "d".repeat(64);
  await assert.rejects(
    quarantine.putCandidate(mismatch),
    (error) => error.code === "quarantine_artifact_mismatch",
  );

  fs.chmodSync(rootDirectory, 0o755);
  await assert.rejects(
    quarantine.putCandidate(quarantineInput(bytes)),
    (error) => error.code === "insecure_quarantine_permissions",
  );
  fs.chmodSync(rootDirectory, 0o700);
  fs.symlinkSync(outsideDirectory, path.join(rootDirectory, "objects"), "dir");
  await assert.rejects(
    quarantine.putCandidate(quarantineInput(bytes)),
    (error) => error.code === "unsafe_quarantine_path",
  );
  assert.deepEqual(fs.readdirSync(outsideDirectory), []);
});

test("filesystem quarantine validates its complete input before touching disk", async (t) => {
  const { createFilesystemFoundryQuarantine } =
    await import("../src/world/storage/filesystemFoundryQuarantine.mjs");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-foundry-quarantine-contract-"),
  );
  t.after(() => fs.rmSync(temporary, { force: true, recursive: true }));
  assert.throws(
    () => createFilesystemFoundryQuarantine({ rootDirectory: "relative" }),
    TypeError,
  );
  const rootDirectory = path.join(temporary, "quarantine");
  const quarantine = createFilesystemFoundryQuarantine({ rootDirectory });
  const bytes = Buffer.from("contract-artifact");
  const valid = () => quarantineInput(Buffer.from(bytes));
  const providerLimited = valid();
  providerLimited.provenance.providerManifest.output.maxBytes = 1;
  providerLimited.provenance.providerManifestSha256 = sha256(
    stableJson(providerLimited.provenance.providerManifest),
  );
  const cases = [
    [null, "invalid_quarantine_candidate"],
    [{ ...valid(), extra: true }, "invalid_quarantine_candidate"],
    [{ ...valid(), schemaVersion: 2 }, "unsupported_quarantine_schema"],
    [{ ...valid(), jobId: "Invalid id" }, "invalid_quarantine_candidate"],
    [{ ...valid(), artifact: null }, "invalid_quarantine_candidate"],
    [
      { ...valid(), artifact: { ...valid().artifact, extra: true } },
      "invalid_quarantine_candidate",
    ],
    [
      { ...valid(), artifact: { ...valid().artifact, mediaType: "" } },
      "invalid_quarantine_artifact",
    ],
    [{ ...valid(), provenance: null }, "invalid_quarantine_candidate"],
    [
      { ...valid(), artifact: { ...valid().artifact, bytes: "raw bytes" } },
      "invalid_quarantine_artifact",
    ],
    [
      {
        ...valid(),
        artifact: {
          ...valid().artifact,
          sha256: "e".repeat(64),
          bytes: Buffer.alloc(0),
        },
      },
      "invalid_quarantine_artifact",
    ],
    [{ ...valid(), provenance: new Date(0) }, "invalid_quarantine_candidate"],
    [
      {
        ...valid(),
        provenance: { ...valid().provenance, unexpected: true },
      },
      "invalid_quarantine_candidate",
    ],
    [
      {
        ...valid(),
        provenance: {
          ...valid().provenance,
          providerManifestSha256: "e".repeat(64),
        },
      },
      "quarantine_provider_manifest_mismatch",
    ],
    [
      {
        ...valid(),
        provenance: {
          ...valid().provenance,
          generator: {
            ...valid().provenance.generator,
            providerId: "different-provider",
          },
        },
      },
      "quarantine_provider_manifest_mismatch",
    ],
    [
      {
        ...valid(),
        artifact: { ...valid().artifact, mediaType: "image/png" },
      },
      "quarantine_provider_manifest_mismatch",
    ],
    [providerLimited, "quarantine_provider_output_limit_exceeded"],
    [
      { ...valid(), provenance: { metadata: "x".repeat(129 * 1024) } },
      "quarantine_metadata_limit_exceeded",
    ],
  ];
  for (const [input, code] of cases) {
    await assert.rejects(
      quarantine.putCandidate(input),
      (error) => error.code === code,
    );
  }
  const cyclic = valid();
  cyclic.provenance.cycle = cyclic.provenance;
  await assert.rejects(
    quarantine.putCandidate(cyclic),
    (error) => error.code === "invalid_quarantine_provenance",
  );
  const tooDeep = valid();
  let nested = {};
  for (let depth = 0; depth < 18; depth += 1) nested = { nested };
  tooDeep.provenance.nested = nested;
  await assert.rejects(
    quarantine.putCandidate(tooDeep),
    (error) => error.code === "quarantine_metadata_limit_exceeded",
  );
  assert.equal(fs.existsSync(rootDirectory), false);
});

test("filesystem quarantine rejects unsafe roots and preexisting object conflicts", async (t) => {
  const { createFilesystemFoundryQuarantine } =
    await import("../src/world/storage/filesystemFoundryQuarantine.mjs");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-foundry-quarantine-conflict-"),
  );
  t.after(() => fs.rmSync(temporary, { force: true, recursive: true }));
  const outsideDirectory = path.join(temporary, "outside");
  const linkedRoot = path.join(temporary, "linked-root");
  fs.mkdirSync(outsideDirectory, { mode: 0o700 });
  fs.symlinkSync(outsideDirectory, linkedRoot, "dir");
  await assert.rejects(
    createFilesystemFoundryQuarantine({
      rootDirectory: linkedRoot,
    }).putCandidate(quarantineInput(Buffer.from("linked-root-artifact"))),
    (error) => error.code === "unsafe_quarantine_path",
  );

  const bytes = Buffer.from("preexisting-object-artifact");
  const input = quarantineInput(bytes);
  const rootDirectory = path.join(temporary, "quarantine");
  const destination = path.join(
    rootDirectory,
    "objects",
    input.artifact.sha256.slice(0, 2),
    input.artifact.sha256,
  );
  fs.mkdirSync(destination, { mode: 0o700, recursive: true });
  await assert.rejects(
    createFilesystemFoundryQuarantine({ rootDirectory }).putCandidate(input),
    (error) => error.code === "quarantine_object_conflict",
  );

  fs.rmSync(destination, { recursive: true });
  fs.writeFileSync(destination, "short", { mode: 0o600 });
  await assert.rejects(
    createFilesystemFoundryQuarantine({ rootDirectory }).putCandidate(input),
    (error) => error.code === "quarantine_object_conflict",
  );
});

test("Foundry CLI executes the checked-in offline job and bounds public metadata", async (t) => {
  const {
    executeJob,
    readJob,
    successOutput,
  } = require("../scripts/run-foundry-job");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-foundry-cli-"),
  );
  t.after(() => fs.rmSync(temporary, { force: true, recursive: true }));
  const jobInput = await readJob();
  const rootDirectory = path.join(temporary, "quarantine");
  const result = await executeJob(jobInput, rootDirectory);
  const output = successOutput(result);
  assert.deepEqual(Object.keys(output).sort(), [
    "approvalStatus",
    "artifactBytes",
    "artifactSha256",
    "candidateId",
    "event",
    "jobId",
    "outcome",
    "providerId",
    "providerManifestSha256",
    "publicationStatus",
    "quarantineId",
    "requestId",
    "service",
  ]);
  assert.equal(output.service, "world-builder");
  assert.equal(output.event, "foundry_candidate_quarantined");
  assert.equal(output.outcome, "success");
  assert.equal(output.approvalStatus, "pending");
  assert.equal(output.publicationStatus, "not-published");
  assert.match(output.artifactSha256, /^[a-f0-9]{64}$/);
  assert.ok(output.artifactBytes > 0);
  assert.equal(JSON.stringify(output).includes("Create a generic"), false);
  assert.equal(JSON.stringify(output).includes("data/generated"), false);
  const recordSha256 = output.quarantineId.slice("foundry-".length);
  const record = JSON.parse(
    fs.readFileSync(
      path.join(
        rootDirectory,
        "records",
        recordSha256.slice(0, 2),
        recordSha256,
      ),
      "utf8",
    ),
  );
  assert.equal(
    record.provenance.providerManifestSha256,
    jobInput.provider.manifestSha256,
  );
  assert.equal(
    record.provenance.providerManifest.execution.maxDurationMs,
    5_000,
  );
  assert.equal(
    record.provenance.providerManifest.providerId,
    "vincity-deterministic-plan",
  );
});

test("Foundry CLI rejects job path traversal with structured output", async () => {
  const { publicFailure, readJob } = require("../scripts/run-foundry-job");
  let rejected;
  try {
    await readJob("data/foundry/jobs/../../../package.json");
  } catch (error) {
    rejected = error;
  }
  assert.ok(rejected);
  const output = publicFailure(rejected);
  assert.deepEqual(output, {
    service: "world-builder",
    event: "foundry_job_failed",
    outcome: "failure",
    code: "unsafe_foundry_job_path",
    message: "Foundry jobs must be JSON files below data/foundry/jobs.",
  });
  assert.deepEqual(
    publicFailure(new Error("private generated bytes: secret")),
    {
      service: "world-builder",
      event: "foundry_job_failed",
      outcome: "failure",
      code: "foundry_job_failed",
      message:
        "Foundry job failed closed; inspect private operator diagnostics.",
    },
  );
});
