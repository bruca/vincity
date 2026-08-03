const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

const digest = (character) => character.repeat(64);
const ZERO_SHA256 = "0".repeat(64);

function request(overrides = {}) {
  return {
    schemaVersion: 1,
    requestId: "generic-cafe-shell-request",
    envelope: {
      crs: "EPSG:32649",
      minEastingM: 520_000,
      minNorthingM: 1_353_000,
      minElevationM: 0,
      maxEastingM: 520_020,
      maxNorthingM: 1_353_020,
      maxElevationM: 12,
    },
    assetKind: "generic-cafe-shell",
    brief:
      "Create a generic unbranded café shell appropriate for central Nha Trang.",
    contentPolicy: {
      generic: true,
      branded: false,
      exactReplica: false,
    },
    inputRights: [
      {
        inputId: "generic-cafe-brief-v1",
        sha256: digest("a"),
        rightsBasis: "owned",
        licenseId: "project-original",
        rightsReviewed: true,
        generatorUseAllowed: true,
      },
    ],
    ...overrides,
  };
}

function job(manifestSha256, overrides = {}) {
  return {
    schemaVersion: 1,
    jobId: "foundry-job-one",
    candidateId: "candidate-one",
    provider: {
      providerId: "vincity-deterministic-plan",
      manifestSha256,
    },
    request: request(),
    seed: "foundry-seed-one",
    ...overrides,
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

async function assertAsyncContractError(action, code) {
  await assert.rejects(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("deterministic Foundry jobs emit only a content-addressed quarantine plan", async () => {
  const {
    DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST,
    DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256,
    runFoundryJob,
  } = await import("../src/world/generation/foundryWorker.mjs");
  let stored;
  const quarantine = {
    putCandidate(record) {
      stored = record;
      return {
        schemaVersion: 1,
        quarantineId: "quarantine-candidate-one",
        sha256: record.artifact.sha256,
        bytes: record.artifact.bytes.byteLength,
      };
    },
  };

  const result = await runFoundryJob({
    job: job(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256),
    quarantine,
  });

  assert.equal(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST.enabled, true);
  assert.equal(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST.generator.modelId, null);
  assert.equal(result.status, "quarantined");
  assert.equal(result.publication.status, "not-published");
  assert.equal(result.approval.status, "pending");
  assert.equal(result.validation.geometry, "review");
  assert.equal(result.artifact.artifactKind, "mock-generation-plan");
  assert.equal(
    result.artifact.mediaType,
    "application/vnd.vincity.foundry-plan+json",
  );
  assert.equal(result.artifact.sha256, stored.artifact.sha256);
  assert.equal(result.artifact.bytes, stored.artifact.bytes.byteLength);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.provenance.inputRights[0]), true);
  assert.deepEqual(Object.keys(result.quarantine), ["quarantineId"]);

  const plan = JSON.parse(Buffer.from(stored.artifact.bytes).toString("utf8"));
  assert.equal(plan.producesMedia, false);
  assert.equal(plan.canonicalGeographyMutation, false);
  assert.equal(plan.approval, "not-granted");
  assert.equal(plan.publication, "not-published");
  assert.equal(plan.briefSha256.length, 64);
  assert.equal(plan.envelope.crs, "EPSG:32649");
  assert.equal(
    createHash("sha256").update(stored.artifact.bytes).digest("hex"),
    result.artifact.sha256,
  );
});

test("deterministic plan bytes and manifest identity are reproducible", async () => {
  const {
    DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST,
    DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256,
    createDeterministicFoundryProvider,
    foundryProviderManifestSha256,
  } = await import("../src/world/generation/foundryWorker.mjs");
  const provider = createDeterministicFoundryProvider();
  const input = {
    request: request(),
    candidateId: "candidate-one",
    seed: "foundry-seed-one",
  };
  const first = await provider.generate(input);
  const second = await provider.generate(input);

  assert.deepEqual(first, second);
  assert.equal(Object.keys(provider).sort().join(","), "generate,manifest");
  assert.equal(
    foundryProviderManifestSha256(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST),
    DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256,
  );
  assert.equal(Object.isFrozen(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST), true);
});

test("Foundry jobs are exact bounded provider bindings", async () => {
  const { DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256, defineFoundryJob } =
    await import("../src/world/generation/foundryWorker.mjs");
  const valid = job(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256);
  const defined = defineFoundryJob(valid);
  assert.deepEqual(defined, valid);
  assert.notEqual(defined, valid);
  assert.equal(Object.isFrozen(defined.request.envelope), true);

  for (const [input, code] of [
    [null, "invalid_foundry_job"],
    [{ ...valid, extra: true }, "invalid_foundry_job"],
    [{ ...valid, schemaVersion: 2 }, "unsupported_foundry_job_schema"],
    [
      {
        ...valid,
        provider: { ...valid.provider, endpoint: "https://provider.invalid" },
      },
      "invalid_foundry_job",
    ],
    [
      { ...valid, provider: { ...valid.provider, manifestSha256: "bad" } },
      "invalid_foundry_manifest_digest",
    ],
    [
      { ...valid, request: request({ brief: "exact replica of a café" }) },
      "prohibited_asset_request",
    ],
    [{ ...valid, seed: "latest" }, "invalid_foundry_job"],
  ]) {
    assertContractError(() => defineFoundryJob(input), code);
  }

  assertContractError(
    () =>
      defineFoundryJob({
        ...valid,
        request: request({
          inputRights: Array.from({ length: 17 }, (_, index) => ({
            ...request().inputRights[0],
            inputId: `input-${index}`,
            sha256: createHash("sha256")
              .update(`foundry-input-${index}`)
              .digest("hex"),
          })),
        }),
      }),
    "foundry_job_limit_exceeded",
  );
});

test("provider manifests require safe execution and complete AI supply chain", async () => {
  const {
    DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST,
    defineFoundryProviderManifest,
  } = await import("../src/world/generation/foundryWorker.mjs");
  const base = clone(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST);

  for (const execution of [
    { ...base.execution, networkAccess: true },
    { ...base.execution, shellAccess: true },
    { ...base.execution, kind: "external-process" },
  ]) {
    assertContractError(
      () =>
        defineFoundryProviderManifest({
          ...base,
          execution,
        }),
      "unsafe_foundry_execution",
    );
  }

  const ai = {
    ...base,
    providerId: "future-reviewed-ai",
    generator: {
      kind: "ai",
      modelId: "future-model-checkpoint",
      version: "1.0.0",
    },
    supplyChain: {
      codeRevision: `git:${"1".repeat(40)}`,
      checkpointSha256: digest("2"),
      checkpointLicenseId: "Apache-2.0",
      dependencyLockSha256: digest("3"),
      sbomSha256: digest("4"),
    },
  };
  assert.equal(
    defineFoundryProviderManifest(ai).supplyChain.checkpointLicenseId,
    "Apache-2.0",
  );
  for (const supplyChain of [
    { ...ai.supplyChain, codeRevision: "latest" },
    { ...ai.supplyChain, codeRevision: `git:${"0".repeat(40)}` },
    { ...ai.supplyChain, checkpointSha256: ZERO_SHA256 },
    { ...ai.supplyChain, checkpointLicenseId: "unknown" },
    { ...ai.supplyChain, dependencyLockSha256: "bad" },
    { ...ai.supplyChain, sbomSha256: null },
  ]) {
    assertContractError(
      () => defineFoundryProviderManifest({ ...ai, supplyChain }),
      "invalid_foundry_supply_chain",
    );
  }
  assertContractError(
    () =>
      defineFoundryProviderManifest({
        ...base,
        supplyChain: { ...base.supplyChain, codeRevision: null },
      }),
    "invalid_foundry_provider_manifest",
  );
});

test("disabled, unaudited, missing, and digest-mismatched providers fail closed", async () => {
  const worker = await import("../src/world/generation/foundryWorker.mjs");
  const base = clone(worker.DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST);
  const generate = worker.createDeterministicFoundryProvider().generate;
  const quarantine = {
    putCandidate() {
      throw new Error("must not be reached");
    },
  };

  const disabledManifest = { ...base, enabled: false };
  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(worker.foundryProviderManifestSha256(disabledManifest)),
        providers: [{ manifest: disabledManifest, generate }],
        quarantine,
      }),
    "foundry_provider_disabled",
  );

  const pendingManifest = {
    ...base,
    audit: {
      status: "pending",
      decisionId: null,
      reviewerId: null,
      reviewedAt: null,
    },
  };
  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(worker.foundryProviderManifestSha256(pendingManifest)),
        providers: [{ manifest: pendingManifest, generate }],
        quarantine,
      }),
    "foundry_provider_not_approved",
  );

  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(worker.DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256, {
          provider: {
            providerId: "unregistered-provider",
            manifestSha256:
              worker.DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256,
          },
        }),
        quarantine,
      }),
    "foundry_provider_not_found",
  );

  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(digest("f")),
        quarantine,
      }),
    "foundry_provider_manifest_mismatch",
  );
});

test("provider output and quarantine receipts are bounded and exact", async () => {
  const worker = await import("../src/world/generation/foundryWorker.mjs");
  const validJob = job(worker.DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256);
  const validProvider = worker.createDeterministicFoundryProvider();

  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: validJob,
        providers: [
          {
            manifest: validProvider.manifest,
            generate: () => ({
              promptOrRecipeSha256: digest("b"),
              bytes: "not-bytes",
            }),
          },
        ],
        quarantine: { putCandidate() {} },
      }),
    "invalid_foundry_provider_output",
  );

  const limitedManifest = {
    ...clone(validProvider.manifest),
    output: { ...clone(validProvider.manifest.output), maxBytes: 1 },
  };
  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(worker.foundryProviderManifestSha256(limitedManifest)),
        providers: [
          {
            manifest: limitedManifest,
            generate: () => ({
              promptOrRecipeSha256: digest("b"),
              bytes: Uint8Array.of(1, 2),
            }),
          },
        ],
        quarantine: { putCandidate() {} },
      }),
    "foundry_provider_output_limit_exceeded",
  );

  const timedManifest = {
    ...clone(validProvider.manifest),
    execution: {
      ...clone(validProvider.manifest.execution),
      maxDurationMs: 1,
    },
  };
  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(worker.foundryProviderManifestSha256(timedManifest)),
        providers: [
          {
            manifest: timedManifest,
            generate: () => new Promise(() => {}),
          },
        ],
        quarantine: { putCandidate() {} },
      }),
    "foundry_provider_timeout",
  );

  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: job(worker.foundryProviderManifestSha256(timedManifest)),
        providers: [
          {
            manifest: timedManifest,
            generate: validProvider.generate,
          },
        ],
        quarantine: { putCandidate: () => new Promise(() => {}) },
      }),
    "foundry_quarantine_timeout",
  );

  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: validJob,
        quarantine: {
          putCandidate(record) {
            return {
              schemaVersion: 1,
              quarantineId: "quarantine-one",
              sha256: digest("e"),
              bytes: record.artifact.bytes.byteLength,
            };
          },
        },
      }),
    "foundry_quarantine_receipt_mismatch",
  );

  await assertAsyncContractError(
    () =>
      worker.runFoundryJob({
        job: validJob,
        quarantine: {
          putCandidate(record) {
            return {
              schemaVersion: 1,
              quarantineId: "quarantine-one",
              sha256: record.artifact.sha256,
              bytes: record.artifact.bytes.byteLength,
              publicUrl: "https://cdn.invalid/release.glb",
            };
          },
        },
      }),
    "invalid_foundry_quarantine_receipt",
  );
});
