// @ts-check

import { createHash } from "node:crypto";
import {
  EngineContractError,
  assertIdentifier,
  assertVersion,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";
import { defineAssetGenerationRequest } from "./assetCandidate.mjs";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const ZERO_SHA256 = "0".repeat(64);
const IMMUTABLE_CODE_REVISION_PATTERN =
  /^(?:git:[a-f0-9]{40}|sha256:[a-f0-9]{64})$/;
const ZERO_GIT_REVISION = `git:${"0".repeat(40)}`;
const ZERO_SHA256_REVISION = `sha256:${ZERO_SHA256}`;
const UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const UNKNOWN_TEXT_PATTERN = /^(?:latest|n\/?a|none|unknown|unspecified)$/i;
const MAX_IDENTIFIER_LENGTH = 128;
const MAX_JOB_BYTES = 64 * 1024;
const MAX_INPUTS = 16;
const MAX_PROVIDERS = 16;
const MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
const ORCHESTRATION_TIMEOUT = Symbol("foundry-orchestration-timeout");

const MANIFEST_KEYS = Object.freeze([
  "schemaVersion",
  "providerId",
  "enabled",
  "audit",
  "generator",
  "supplyChain",
  "execution",
  "output",
]);
const AUDIT_KEYS = Object.freeze([
  "status",
  "decisionId",
  "reviewerId",
  "reviewedAt",
]);
const GENERATOR_KEYS = Object.freeze(["kind", "modelId", "version"]);
const SUPPLY_CHAIN_KEYS = Object.freeze([
  "codeRevision",
  "checkpointSha256",
  "checkpointLicenseId",
  "dependencyLockSha256",
  "sbomSha256",
]);
const EXECUTION_KEYS = Object.freeze([
  "kind",
  "networkAccess",
  "shellAccess",
  "maxDurationMs",
]);
const OUTPUT_KEYS = Object.freeze([
  "artifactKind",
  "mediaType",
  "maxBytes",
  "license",
]);
const LICENSE_KEYS = Object.freeze([
  "id",
  "rightsReviewed",
  "commercialUse",
  "modify",
  "redistribute",
  "offlineCache",
]);
const JOB_KEYS = Object.freeze([
  "schemaVersion",
  "jobId",
  "candidateId",
  "provider",
  "request",
  "seed",
]);
const JOB_PROVIDER_KEYS = Object.freeze(["providerId", "manifestSha256"]);
const PROVIDER_DESCRIPTOR_KEYS = Object.freeze(["manifest", "generate"]);
const GENERATED_KEYS = Object.freeze(["promptOrRecipeSha256", "bytes"]);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "quarantineId",
  "sha256",
  "bytes",
]);
const AUDIT_STATUSES = new Set(["approved", "blocked", "pending"]);
const OUTPUT_MEDIA_TYPES = new Set([
  "application/vnd.vincity.foundry-plan+json",
  "image/ktx2",
  "image/png",
  "image/webp",
  "model/gltf-binary",
]);

const DETERMINISTIC_RECIPE = deepFreeze({
  schemaVersion: 1,
  recipeId: "foundry-mock-generation-plan",
  recipeVersion: "1.0.0",
  behavior:
    "Create a content-addressed plan only; do not inspect source media, generate media, change canonical geography, approve output, or publish a release.",
});

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function assertExactObject(value, expectedKeys, code, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(code, `${label} must be an object with an exact shape.`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(code, `${label} must contain only its documented fields.`);
  }
}

function assertBoundedIdentifier(value, label) {
  assertIdentifier(value, label);
  if (value.length > MAX_IDENTIFIER_LENGTH) {
    fail("invalid_identifier", `${label} must not exceed 128 characters.`);
  }
}

function assertKnownText(value, code, label, maximum = 128) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    value.length === 0 ||
    value.length > maximum ||
    value.normalize("NFC") !== value ||
    UNKNOWN_TEXT_PATTERN.test(value)
  ) {
    fail(code, `${label} must be explicit, bounded, trimmed NFC text.`);
  }
}

function assertSha256(value, code, label) {
  if (
    typeof value !== "string" ||
    !SHA256_PATTERN.test(value) ||
    value === ZERO_SHA256
  ) {
    fail(code, `${label} must be a non-placeholder lowercase SHA-256 hash.`);
  }
}

function isUtcTimestamp(value) {
  return (
    typeof value === "string" &&
    UTC_TIMESTAMP_PATTERN.test(value) &&
    Number.isFinite(Date.parse(value))
  );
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

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Bound how long this orchestration call waits for a trusted in-process port.
 * This is not execution isolation: synchronous work can still block Node, and
 * an asynchronous implementation can continue unless it cooperatively stops.
 * Any media-producing provider therefore still needs a killable isolated
 * process and operating-system resource limits before it can be enabled.
 */
async function waitForPort(promise, maximumDurationMs) {
  let timeoutId;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timeoutId = setTimeout(
          () => reject(ORCHESTRATION_TIMEOUT),
          maximumDurationMs,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function defineOutputLicense(input) {
  assertExactObject(
    input,
    LICENSE_KEYS,
    "invalid_foundry_provider_manifest",
    "Provider output licence",
  );
  assertKnownText(
    input.id,
    "invalid_foundry_provider_manifest",
    "Provider output licence id",
  );
  if (
    input.rightsReviewed !== true ||
    input.commercialUse !== true ||
    input.modify !== true ||
    input.redistribute !== true ||
    input.offlineCache !== true
  ) {
    fail(
      "unapproved_foundry_output_license",
      "Provider output terms must be reviewed for all required Vincity uses.",
    );
  }
}

function defineAudit(input) {
  assertExactObject(
    input,
    AUDIT_KEYS,
    "invalid_foundry_provider_manifest",
    "Provider audit",
  );
  if (!AUDIT_STATUSES.has(input.status)) {
    fail(
      "invalid_foundry_provider_manifest",
      "Provider audit status must be approved, blocked, or pending.",
    );
  }
  if (input.status === "pending") {
    if (
      input.decisionId !== null ||
      input.reviewerId !== null ||
      input.reviewedAt !== null
    ) {
      fail(
        "invalid_foundry_provider_manifest",
        "A pending provider audit cannot claim a completed decision.",
      );
    }
    return;
  }
  assertBoundedIdentifier(input.decisionId, "provider audit decision id");
  assertKnownText(
    input.reviewerId,
    "invalid_foundry_provider_manifest",
    "Provider audit reviewer id",
  );
  if (!isUtcTimestamp(input.reviewedAt)) {
    fail(
      "invalid_foundry_provider_manifest",
      "A completed provider audit requires a UTC review time.",
    );
  }
}

function defineSupplyChain(input, generatorKind) {
  assertExactObject(
    input,
    SUPPLY_CHAIN_KEYS,
    "invalid_foundry_provider_manifest",
    "Provider supply chain",
  );
  if (generatorKind === "procedural") {
    if (
      typeof input.codeRevision !== "string" ||
      !/^sha256:[a-f0-9]{64}$/.test(input.codeRevision) ||
      input.codeRevision === ZERO_SHA256_REVISION ||
      SUPPLY_CHAIN_KEYS.slice(1).some((key) => input[key] !== null)
    ) {
      fail(
        "invalid_foundry_provider_manifest",
        "Procedural providers require a content-addressed code/recipe revision and explicit null model supply-chain fields.",
      );
    }
    return;
  }
  if (
    typeof input.codeRevision !== "string" ||
    !IMMUTABLE_CODE_REVISION_PATTERN.test(input.codeRevision) ||
    input.codeRevision === ZERO_GIT_REVISION ||
    input.codeRevision === ZERO_SHA256_REVISION
  ) {
    fail(
      "invalid_foundry_supply_chain",
      "AI providers require an immutable git or SHA-256 code revision.",
    );
  }
  assertSha256(
    input.checkpointSha256,
    "invalid_foundry_supply_chain",
    "Model checkpoint digest",
  );
  assertKnownText(
    input.checkpointLicenseId,
    "invalid_foundry_supply_chain",
    "Model checkpoint licence id",
  );
  assertSha256(
    input.dependencyLockSha256,
    "invalid_foundry_supply_chain",
    "Provider dependency-lock digest",
  );
  assertSha256(
    input.sbomSha256,
    "invalid_foundry_supply_chain",
    "Provider SBOM digest",
  );
}

/**
 * Validate and freeze a provider manifest. Structural validation is separate
 * from execution admission so disabled, blocked, and pending manifests can be
 * represented but can never run.
 *
 * @param {unknown} input
 */
export function defineFoundryProviderManifest(input) {
  const manifest = cloneJson(input, "Foundry provider manifest");
  assertExactObject(
    manifest,
    MANIFEST_KEYS,
    "invalid_foundry_provider_manifest",
    "Foundry provider manifest",
  );
  if (manifest.schemaVersion !== 1) {
    fail(
      "unsupported_foundry_provider_schema",
      "Foundry provider manifests must use schema version 1.",
    );
  }
  assertBoundedIdentifier(manifest.providerId, "Foundry provider id");
  if (typeof manifest.enabled !== "boolean") {
    fail(
      "invalid_foundry_provider_manifest",
      "Foundry provider enabled must be a boolean.",
    );
  }
  defineAudit(manifest.audit);

  assertExactObject(
    manifest.generator,
    GENERATOR_KEYS,
    "invalid_foundry_provider_manifest",
    "Provider generator",
  );
  if (!new Set(["ai", "procedural"]).has(manifest.generator.kind)) {
    fail(
      "invalid_foundry_provider_manifest",
      "Provider generator kind must be ai or procedural.",
    );
  }
  assertVersion(manifest.generator.version, "Foundry generator version");
  if (manifest.generator.kind === "procedural") {
    if (manifest.generator.modelId !== null) {
      fail(
        "invalid_foundry_provider_manifest",
        "Procedural providers must record modelId as null.",
      );
    }
  } else {
    assertKnownText(
      manifest.generator.modelId,
      "invalid_foundry_provider_manifest",
      "Provider model id",
    );
  }
  defineSupplyChain(manifest.supplyChain, manifest.generator.kind);

  assertExactObject(
    manifest.execution,
    EXECUTION_KEYS,
    "invalid_foundry_provider_manifest",
    "Provider execution policy",
  );
  if (
    manifest.execution.kind !== "in-process" ||
    manifest.execution.networkAccess !== false ||
    manifest.execution.shellAccess !== false ||
    !Number.isSafeInteger(manifest.execution.maxDurationMs) ||
    manifest.execution.maxDurationMs < 1 ||
    manifest.execution.maxDurationMs > 15 * 60 * 1_000
  ) {
    fail(
      "unsafe_foundry_execution",
      "This worker accepts only bounded in-process providers with network and shell access denied.",
    );
  }

  assertExactObject(
    manifest.output,
    OUTPUT_KEYS,
    "invalid_foundry_provider_manifest",
    "Provider output contract",
  );
  assertBoundedIdentifier(
    manifest.output.artifactKind,
    "Foundry output artifact kind",
  );
  if (!OUTPUT_MEDIA_TYPES.has(manifest.output.mediaType)) {
    fail(
      "unsupported_foundry_output",
      "Provider output media type is not an approved static format.",
    );
  }
  if (
    !Number.isSafeInteger(manifest.output.maxBytes) ||
    manifest.output.maxBytes <= 0 ||
    manifest.output.maxBytes > MAX_ARTIFACT_BYTES
  ) {
    fail(
      "invalid_foundry_provider_manifest",
      "Provider output must have a positive limit no larger than 64 MiB.",
    );
  }
  defineOutputLicense(manifest.output.license);
  return deepFreeze(manifest);
}

export function foundryProviderManifestSha256(manifestInput) {
  const manifest = defineFoundryProviderManifest(manifestInput);
  return sha256(stableJson(manifest));
}

/** Validate and freeze a bounded provider-bound Foundry job. */
export function defineFoundryJob(input) {
  const job = cloneJson(input, "Foundry job");
  assertExactObject(job, JOB_KEYS, "invalid_foundry_job", "Foundry job");
  if (job.schemaVersion !== 1) {
    fail(
      "unsupported_foundry_job_schema",
      "Foundry jobs must use schema version 1.",
    );
  }
  assertBoundedIdentifier(job.jobId, "Foundry job id");
  assertBoundedIdentifier(job.candidateId, "Foundry candidate id");
  assertExactObject(
    job.provider,
    JOB_PROVIDER_KEYS,
    "invalid_foundry_job",
    "Foundry job provider binding",
  );
  assertBoundedIdentifier(job.provider.providerId, "Foundry provider id");
  assertSha256(
    job.provider.manifestSha256,
    "invalid_foundry_manifest_digest",
    "Foundry provider manifest digest",
  );
  const request = defineAssetGenerationRequest(job.request);
  if (
    request.requestId.length > MAX_IDENTIFIER_LENGTH ||
    request.assetKind.length > MAX_IDENTIFIER_LENGTH ||
    request.inputRights.length > MAX_INPUTS
  ) {
    fail(
      "foundry_job_limit_exceeded",
      "Foundry jobs allow bounded identifiers and at most 16 input records.",
    );
  }
  assertKnownText(job.seed, "invalid_foundry_job", "Foundry seed");
  const defined = { ...job, request };
  if (Buffer.byteLength(stableJson(defined), "utf8") > MAX_JOB_BYTES) {
    fail(
      "foundry_job_limit_exceeded",
      "Foundry job metadata must not exceed 64 KiB.",
    );
  }
  return deepFreeze(defined);
}

function defineProviders(providerInputs) {
  if (!Array.isArray(providerInputs) || providerInputs.length === 0) {
    fail(
      "invalid_foundry_providers",
      "At least one Foundry provider descriptor is required.",
    );
  }
  if (providerInputs.length > MAX_PROVIDERS) {
    fail(
      "foundry_provider_limit_exceeded",
      "At most 16 Foundry providers may be registered for one worker.",
    );
  }
  const providers = new Map();
  for (const descriptor of providerInputs) {
    assertExactObject(
      descriptor,
      PROVIDER_DESCRIPTOR_KEYS,
      "invalid_foundry_providers",
      "Foundry provider descriptor",
    );
    const manifest = defineFoundryProviderManifest(descriptor.manifest);
    if (typeof descriptor.generate !== "function") {
      fail(
        "invalid_foundry_providers",
        "Foundry provider generate must be a function.",
      );
    }
    if (providers.has(manifest.providerId)) {
      fail(
        "duplicate_foundry_provider",
        "Foundry provider identifiers must be unique.",
      );
    }
    providers.set(
      manifest.providerId,
      Object.freeze({ manifest, generate: descriptor.generate }),
    );
  }
  return providers;
}

function assertProviderMayRun(provider, job) {
  const { manifest } = provider;
  if (manifest.enabled !== true) {
    fail(
      "foundry_provider_disabled",
      "The selected Foundry provider is disabled.",
    );
  }
  if (manifest.audit.status !== "approved") {
    fail(
      "foundry_provider_not_approved",
      "The selected Foundry provider has not passed an approved audit.",
    );
  }
  const manifestSha256 = foundryProviderManifestSha256(manifest);
  if (manifestSha256 !== job.provider.manifestSha256) {
    fail(
      "foundry_provider_manifest_mismatch",
      "The selected provider manifest does not match the digest bound to the job.",
    );
  }
  return manifestSha256;
}

function defineGeneratedOutput(value, manifest) {
  assertExactObject(
    value,
    GENERATED_KEYS,
    "invalid_foundry_provider_output",
    "Foundry provider output",
  );
  assertSha256(
    value.promptOrRecipeSha256,
    "invalid_foundry_provider_output",
    "Provider prompt or recipe digest",
  );
  if (!(value.bytes instanceof Uint8Array)) {
    fail(
      "invalid_foundry_provider_output",
      "Foundry provider bytes must be a Uint8Array.",
    );
  }
  const bytes = Uint8Array.from(value.bytes);
  if (bytes.byteLength === 0 || bytes.byteLength > manifest.output.maxBytes) {
    fail(
      "foundry_provider_output_limit_exceeded",
      "Foundry provider output is empty or exceeds its reviewed byte limit.",
    );
  }
  return { promptOrRecipeSha256: value.promptOrRecipeSha256, bytes };
}

function defineQuarantineReceipt(input, artifact) {
  const receipt = cloneJson(input, "Foundry quarantine receipt");
  assertExactObject(
    receipt,
    RECEIPT_KEYS,
    "invalid_foundry_quarantine_receipt",
    "Foundry quarantine receipt",
  );
  if (receipt.schemaVersion !== 1) {
    fail(
      "invalid_foundry_quarantine_receipt",
      "Foundry quarantine receipts must use schema version 1.",
    );
  }
  assertBoundedIdentifier(receipt.quarantineId, "Foundry quarantine id");
  assertSha256(
    receipt.sha256,
    "invalid_foundry_quarantine_receipt",
    "Quarantined artifact digest",
  );
  if (receipt.sha256 !== artifact.sha256 || receipt.bytes !== artifact.bytes) {
    fail(
      "foundry_quarantine_receipt_mismatch",
      "Quarantine receipt must bind the exact candidate bytes.",
    );
  }
  return deepFreeze(receipt);
}

function createResult(job, provenance, artifact, receipt) {
  return deepFreeze({
    schemaVersion: 1,
    status: "quarantined",
    jobId: job.jobId,
    candidateId: job.candidateId,
    requestId: job.request.requestId,
    provenance,
    artifact: {
      artifactKind: artifact.artifactKind,
      mediaType: artifact.mediaType,
      sha256: artifact.sha256,
      bytes: artifact.bytes,
    },
    quarantine: { quarantineId: receipt.quarantineId },
    validation: {
      fileSafety: "review",
      geometry: "review",
      performance: "review",
      privacy: "review",
      rights: "review",
      similarity: "review",
    },
    approval: {
      status: "pending",
      reviewerId: null,
      reviewedAt: null,
      approvedSha256: null,
    },
    publication: {
      status: "not-published",
      worldReleaseId: null,
    },
  });
}

/**
 * Run one bounded candidate-generation job and write only to a supplied
 * quarantine port. This module has no network, shell, catalogue, release, or
 * realm adapter.
 *
 * @param {{job: unknown, providers?: unknown[], quarantine: {putCandidate: (record: object) => Promise<unknown> | unknown}}} input
 */
export async function runFoundryJob({ job: jobInput, providers, quarantine }) {
  const job = defineFoundryJob(jobInput);
  const providerMap = defineProviders(
    providers === undefined
      ? [createDeterministicFoundryProvider()]
      : providers,
  );
  const provider = providerMap.get(job.provider.providerId);
  if (!provider) {
    fail(
      "foundry_provider_not_found",
      "The Foundry job references an unregistered provider.",
    );
  }
  const providerManifestSha256 = assertProviderMayRun(provider, job);
  if (!quarantine || typeof quarantine.putCandidate !== "function") {
    fail(
      "invalid_foundry_quarantine",
      "Foundry jobs require a candidate-quarantine port.",
    );
  }

  let rawOutput;
  try {
    rawOutput = await waitForPort(
      provider.generate({
        request: job.request,
        candidateId: job.candidateId,
        seed: job.seed,
      }),
      provider.manifest.execution.maxDurationMs,
    );
  } catch (error) {
    if (error === ORCHESTRATION_TIMEOUT) {
      fail(
        "foundry_provider_timeout",
        "The selected Foundry provider exceeded its reviewed orchestration wait.",
      );
    }
    fail(
      "foundry_provider_failed",
      "The selected Foundry provider failed without producing candidate bytes.",
    );
  }
  const generated = defineGeneratedOutput(rawOutput, provider.manifest);
  const artifactSha256 = sha256(generated.bytes);
  const artifact = {
    artifactKind: provider.manifest.output.artifactKind,
    mediaType: provider.manifest.output.mediaType,
    sha256: artifactSha256,
    bytes: generated.bytes.byteLength,
  };
  const provenance = deepFreeze({
    providerManifestSha256,
    providerManifest: provider.manifest,
    generator: {
      kind: provider.manifest.generator.kind,
      providerId: provider.manifest.providerId,
      modelId: provider.manifest.generator.modelId,
      version: provider.manifest.generator.version,
    },
    promptOrRecipeSha256: generated.promptOrRecipeSha256,
    inputRights: job.request.inputRights,
    seed: job.seed,
  });

  let rawReceipt;
  try {
    rawReceipt = await waitForPort(
      quarantine.putCandidate({
        schemaVersion: 1,
        jobId: job.jobId,
        candidateId: job.candidateId,
        requestId: job.request.requestId,
        artifact: {
          ...artifact,
          bytes: Uint8Array.from(generated.bytes),
        },
        provenance,
      }),
      provider.manifest.execution.maxDurationMs,
    );
  } catch (error) {
    if (error === ORCHESTRATION_TIMEOUT) {
      fail(
        "foundry_quarantine_timeout",
        "Candidate quarantine exceeded the bounded orchestration wait; its eventual write outcome is unknown.",
      );
    }
    fail(
      "foundry_quarantine_failed",
      "Candidate quarantine failed before a receipt was recorded.",
    );
  }
  const receipt = defineQuarantineReceipt(rawReceipt, artifact);
  return createResult(job, provenance, artifact, receipt);
}

const DETERMINISTIC_RECIPE_SHA256 = sha256(stableJson(DETERMINISTIC_RECIPE));

export const DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST =
  defineFoundryProviderManifest({
    schemaVersion: 1,
    providerId: "vincity-deterministic-plan",
    enabled: true,
    audit: {
      status: "approved",
      decisionId: "deterministic-plan-provider",
      reviewerId: "vincity-maintainers",
      reviewedAt: "2026-08-02T00:00:00Z",
    },
    generator: {
      kind: "procedural",
      modelId: null,
      version: DETERMINISTIC_RECIPE.recipeVersion,
    },
    supplyChain: {
      codeRevision: `sha256:${DETERMINISTIC_RECIPE_SHA256}`,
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
      artifactKind: "mock-generation-plan",
      mediaType: "application/vnd.vincity.foundry-plan+json",
      maxBytes: MAX_JOB_BYTES,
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

export const DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST_SHA256 =
  foundryProviderManifestSha256(DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST);

/** Return the only bundled provider: a deterministic, non-media plan. */
export function createDeterministicFoundryProvider() {
  return Object.freeze({
    manifest: DETERMINISTIC_FOUNDRY_PROVIDER_MANIFEST,
    async generate({ request, candidateId, seed }) {
      const plan = {
        schemaVersion: 1,
        planType: "mock-generation-plan",
        recipe: {
          id: DETERMINISTIC_RECIPE.recipeId,
          version: DETERMINISTIC_RECIPE.recipeVersion,
        },
        candidateId,
        requestId: request.requestId,
        assetKind: request.assetKind,
        envelope: request.envelope,
        contentPolicy: request.contentPolicy,
        briefSha256: sha256(request.brief),
        inputDigests: request.inputRights.map(({ inputId, sha256 }) => ({
          inputId,
          sha256,
        })),
        seed,
        producesMedia: false,
        canonicalGeographyMutation: false,
        approval: "not-granted",
        publication: "not-published",
      };
      return {
        promptOrRecipeSha256: DETERMINISTIC_RECIPE_SHA256,
        bytes: Buffer.from(`${stableJson(plan)}\n`, "utf8"),
      };
    },
  });
}
