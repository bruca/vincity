const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createHash, generateKeyPairSync, sign } = require("node:crypto");

const projectRoot = path.resolve(__dirname, "..");
const jobPath = path.join(
  projectRoot,
  "data/world/nha-trang-core-v1/jobs/downtown-preview.json",
);
const featureId = "osm-way-776833646-building";

async function basePack(releaseId = "nha-trang-core-v1") {
  const { buildWorldPack } =
    await import("../src/world/build/worldBuilder.mjs");
  const job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
  job.releaseId = releaseId;
  const sourceBytes = fs.readFileSync(path.join(projectRoot, job.source.path));
  const buildingSourceBytes = job.buildingSource
    ? fs.readFileSync(path.join(projectRoot, job.buildingSource.path))
    : null;
  return buildWorldPack({ job, sourceBytes, buildingSourceBytes });
}

async function candidateBundle(pack = null) {
  const { createDeterministicBuildingVisualCandidate } =
    await import("../src/world/generation/developmentVisualPreview.mjs");
  return createDeterministicBuildingVisualCandidate({
    worldPack: pack || (await basePack()),
    featureId,
  });
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseGlbJson(bytes) {
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString("utf8"));
}

function assetBytes(pack, artifactId) {
  const artifact = pack.manifest.artifacts.find(({ id }) => id === artifactId);
  assert.ok(artifact, `missing artifact ${artifactId}`);
  const asset = pack.assets.find(
    ({ path: assetPath }) => assetPath === artifact.url,
  );
  assert.ok(asset, `missing bytes for ${artifactId}`);
  assert.equal(asset.bytes.length, artifact.bytes);
  assert.equal(sha256(asset.bytes), artifact.digest.replace("sha256:", ""));
  return asset.bytes;
}

async function curatorAuthority({
  curatorId = "nguyen-an",
  status = "active",
  registryId = "vincity-test-visual-curators-v1",
  keys = generateKeyPairSync("ed25519"),
} = {}) {
  const { spkiPublicKeySha256 } =
    await import("../src/world/generation/visualReviewTrust.mjs");
  const pem = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
  const curator = {
    curatorId,
    displayName: "Nguyễn An",
    status,
    scope: "world-visual-review",
    addedAt: "2026-08-01T00:00:00Z",
    revokedAt: status === "revoked" ? "2026-08-03T00:00:00Z" : null,
    publicKey: {
      algorithm: "Ed25519",
      format: "spki-pem",
      sha256: spkiPublicKeySha256(pem),
      pem,
    },
  };
  return {
    privateKey: keys.privateKey,
    curator,
    registry: {
      schemaVersion: 1,
      registryId,
      curators: [curator],
    },
  };
}

async function attestation(bundle, authority, overrides = {}) {
  const { serializeVisualReviewAttestationPayload } =
    await import("../src/world/generation/visualReviewTrust.mjs");
  const payload = {
    schemaVersion: 1,
    promotionId: "synthetic-human-promotion-contract",
    kind: "human-curator-attestation",
    registryId: authority.registry.registryId,
    curatorId: authority.curator.curatorId,
    baseWorldReleaseId: bundle.baseWorldReleaseId,
    newWorldReleaseId: "nha-trang-core-v1-human-reviewed-test",
    packId: bundle.packId,
    featureId: bundle.featureId,
    candidateId: bundle.candidate.candidateId,
    approvedSha256: bundle.candidate.artifact.sha256,
    approvedValidationSha256: bundle.validationSha256,
    approvedProvenanceSha256: bundle.provenanceSha256,
    approvedInputRightsSha256: bundle.inputRightsSha256,
    approvedOutputLicenseSha256: bundle.outputLicenseSha256,
    reviewedAt: "2026-08-02T12:00:00Z",
    notes:
      "Synthetic unit-test attestation for the locked promotion contract only.",
    ...overrides,
  };
  return {
    ...payload,
    // Synthetic keys exist only in memory for this contract test.
    signature: {
      algorithm: "Ed25519",
      encoding: "base64",
      keySha256: authority.curator.publicKey.sha256,
      value: sign(
        null,
        serializeVisualReviewAttestationPayload(payload),
        authority.privateKey,
      ).toString("base64"),
    },
  };
}

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("deterministic building visual is original, bounded, and technically gated", async () => {
  const first = await candidateBundle();
  const second = await candidateBundle();
  assert.equal(first.baseWorldReleaseId, "nha-trang-core-v1");
  assert.equal(first.featureId, featureId);
  assert.equal(first.candidate.approval.status, "pending");
  assert.equal(first.candidate.approval.reviewerId, null);
  assert.equal(first.candidate.approval.approvedSha256, null);
  assert.equal(first.validation.status, "pass");
  assert.deepEqual(first.validation.gates, {
    geometry: "pass",
    performance: "pass",
    similarity: "pass",
    privacy: "pass",
    fileSafety: "pass",
  });
  assert.equal(first.validation.evidence.inputMedia, 0);
  assert.equal(first.validation.evidence.externalResources, 0);
  assert.equal(first.validation.evidence.canonicalGeographyMutation, false);
  assert.deepEqual(first.candidateBytes, second.candidateBytes);
  assert.equal(first.validationSha256, second.validationSha256);
  assert.deepEqual(first.provenanceBytes, second.provenanceBytes);
  assert.equal(first.provenanceSha256, second.provenanceSha256);
  assert.equal(first.inputRightsSha256, second.inputRightsSha256);
  assert.equal(first.outputLicenseSha256, second.outputLicenseSha256);
  assert.equal(sha256(first.provenanceBytes), first.provenanceSha256);
  assert.equal(
    first.candidate.artifact.sha256,
    "3f4e1fea2f436298f751e00e378960359f4865a7ae7e1480a5555be7c6122081",
  );
  assert.equal(
    first.validationSha256,
    "448419425139b8bf231d87aa0f3a903b6af082a8daee9ab2b8ee026d047df98b",
  );
  const artifactBounds = first.candidate.artifact.bounds;
  const envelope = first.request.envelope;
  assert.ok(artifactBounds.minEastingM >= envelope.minEastingM - 1e-5);
  assert.ok(artifactBounds.maxEastingM <= envelope.maxEastingM + 1e-5);
  assert.ok(artifactBounds.minNorthingM >= envelope.minNorthingM - 1e-5);
  assert.ok(artifactBounds.maxNorthingM <= envelope.maxNorthingM + 1e-5);
  assert.ok(artifactBounds.maxElevationM <= envelope.maxElevationM);

  const gltf = parseGlbJson(first.candidateBytes);
  assert.equal(
    gltf.nodes[0].name,
    "Vincity generic building visual development candidate",
  );
  assert.deepEqual(gltf.extras.featureBinding, {
    featureId,
    presentation: "overlay-canonical-mock",
    canonicalGeographyMutation: false,
  });
  assert.equal(JSON.stringify(gltf).includes("approved"), false);
  assert.equal(JSON.stringify(gltf).includes("https://"), false);
});

test("development manifest exposes only a pending non-published exact-hash catalogue", async () => {
  const pack = await basePack();
  const bundle = await candidateBundle(pack);
  const { stageDevelopmentVisualPreview } =
    await import("../src/world/generation/developmentVisualPreview.mjs");
  const staged = stageDevelopmentVisualPreview({
    worldPack: pack,
    candidateBundle: bundle,
  });
  assert.equal(
    new Set(staged.assets.map(({ path: assetPath }) => assetPath)).size,
    staged.assets.length,
  );
  assert.equal(staged.manifest.releaseId, pack.manifest.releaseId);
  assert.deepEqual(staged.manifest.developmentVisualPreview, {
    schemaVersion: 1,
    developmentOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    catalogueArtifactId: "development-visual-catalogue",
  });
  const catalogue = JSON.parse(
    assetBytes(staged, "development-visual-catalogue"),
  );
  assert.equal(catalogue.worldReleaseId, pack.manifest.releaseId);
  assert.equal(catalogue.developmentOnly, true);
  assert.equal(catalogue.reviewStatus, "pending");
  assert.equal(catalogue.publicationStatus, "not-published");
  assert.equal(catalogue.entries.length, 1);
  const entry = catalogue.entries[0];
  assert.equal(entry.featureId, featureId);
  assert.equal(entry.presentation, "overlay-canonical-mock");
  assert.equal(entry.candidate.sha256, bundle.candidate.artifact.sha256);
  assert.deepEqual(entry.review, {
    status: "pending",
    reviewerId: null,
    reviewedAt: null,
    approvedSha256: null,
  });
  assert.deepEqual(entry.publication, {
    status: "not-published",
    worldReleaseId: null,
  });
  const modelBytes = assetBytes(staged, entry.artifactId);
  const validationBytes = assetBytes(staged, entry.validationArtifactId);
  const provenance = JSON.parse(assetBytes(staged, entry.provenanceArtifactId));
  assert.equal(sha256(modelBytes), entry.candidate.sha256);
  assert.equal(sha256(validationBytes), entry.technicalValidation.sha256);
  assert.equal(provenance.worldReleaseId, staged.manifest.releaseId);
  assert.equal(provenance.featureId, entry.featureId);
  assert.equal(provenance.candidate.artifact.sha256, entry.candidate.sha256);
  assert.equal(provenance.candidate.approval.status, "pending");
  assert.equal(provenance.publication.status, "not-published");
  assert.deepEqual(
    assetBytes(staged, entry.provenanceArtifactId),
    bundle.provenanceBytes,
  );

  assertContractError(
    () =>
      stageDevelopmentVisualPreview({
        worldPack: staged,
        candidateBundle: bundle,
      }),
    "invalid_development_visual_stage",
  );
  bundle.candidateBytes[0] ^= 0xff;
  assertContractError(
    () =>
      stageDevelopmentVisualPreview({
        worldPack: pack,
        candidateBundle: bundle,
      }),
    "development_visual_integrity_failed",
  );
});

test("promotion authenticates a registered curator and binds every signed evidence hash", async () => {
  const bundle = await candidateBundle();
  const { defineHumanVisualPromotionAttestation } =
    await import("../src/world/generation/developmentVisualPreview.mjs");
  const authority = await curatorAuthority();
  const input = await attestation(bundle, authority);
  const verified = defineHumanVisualPromotionAttestation(
    input,
    bundle,
    authority.registry,
  );
  assert.deepEqual(verified.attestation, input);
  assert.deepEqual(verified.curator, {
    curatorId: authority.curator.curatorId,
    publicKeySha256: authority.curator.publicKey.sha256,
  });

  assertContractError(
    () =>
      defineHumanVisualPromotionAttestation(null, bundle, authority.registry),
    "invalid_visual_review_attestation",
  );
  const wrongKind = { ...input, kind: "development-fixture" };
  assertContractError(
    () =>
      defineHumanVisualPromotionAttestation(
        wrongKind,
        bundle,
        authority.registry,
      ),
    "invalid_visual_review_attestation",
  );
  const sameRelease = {
    ...input,
    newWorldReleaseId: bundle.baseWorldReleaseId,
  };
  assertContractError(
    () =>
      defineHumanVisualPromotionAttestation(
        sameRelease,
        bundle,
        authority.registry,
      ),
    "invalid_visual_review_attestation",
  );

  const tamperedHashes = [
    ["approvedSha256", "a".repeat(64)],
    ["approvedValidationSha256", "b".repeat(64)],
    ["approvedProvenanceSha256", "c".repeat(64)],
    ["approvedInputRightsSha256", "d".repeat(64)],
    ["approvedOutputLicenseSha256", "e".repeat(64)],
  ];
  for (const [field, replacement] of tamperedHashes) {
    const tampered = await attestation(bundle, authority, {
      [field]: replacement,
    });
    assertContractError(
      () =>
        defineHumanVisualPromotionAttestation(
          tampered,
          bundle,
          authority.registry,
        ),
      "visual_review_binding_mismatch",
    );
  }
});

test("curator trust fails closed for unknown, revoked, duplicate, and invalid signatures", async () => {
  const bundle = await candidateBundle();
  const authority = await curatorAuthority();
  const input = await attestation(bundle, authority);
  const { defineHumanVisualPromotionAttestation } =
    await import("../src/world/generation/developmentVisualPreview.mjs");
  const { defineTrustedCuratorRegistry } =
    await import("../src/world/generation/visualReviewTrust.mjs");

  assertContractError(
    () =>
      defineHumanVisualPromotionAttestation(input, bundle, {
        ...authority.registry,
        curators: [],
      }),
    "untrusted_visual_curator",
  );
  const revokedRegistry = {
    ...authority.registry,
    curators: [
      {
        ...authority.curator,
        status: "revoked",
        revokedAt: "2026-08-03T00:00:00Z",
      },
    ],
  };
  assertContractError(
    () => defineHumanVisualPromotionAttestation(input, bundle, revokedRegistry),
    "untrusted_visual_curator",
  );

  const invalidSignature = structuredClone(input);
  invalidSignature.signature.value = Buffer.alloc(64, 7).toString("base64");
  assertContractError(
    () =>
      defineHumanVisualPromotionAttestation(
        invalidSignature,
        bundle,
        authority.registry,
      ),
    "visual_review_signature_failed",
  );

  const duplicateKey = {
    ...authority.registry,
    curators: [
      authority.curator,
      {
        ...authority.curator,
        curatorId: "tran-binh",
        displayName: "Trần Bình",
      },
    ],
  };
  assertContractError(
    () => defineTrustedCuratorRegistry(duplicateKey),
    "duplicate_curator_registry_entry",
  );
});

test("human promotion rebuilds internal release bindings before staging reviewed bytes", async () => {
  const bundle = await candidateBundle();
  const authority = await curatorAuthority();
  const input = await attestation(bundle, authority);
  const promotedBase = await basePack(input.newWorldReleaseId);
  const { stageHumanReviewedVisualRelease } =
    await import("../src/world/generation/developmentVisualPreview.mjs");
  const promoted = stageHumanReviewedVisualRelease({
    promotedWorldPack: promotedBase,
    candidateBundle: bundle,
    attestation: input,
    curatorRegistry: authority.registry,
  });
  assert.equal(
    new Set(promoted.assets.map(({ path: assetPath }) => assetPath)).size,
    promoted.assets.length,
  );
  assert.equal(promoted.manifest.releaseId, input.newWorldReleaseId);
  assert.equal(
    promoted.manifest.approvedVisuals.baseWorldReleaseId,
    bundle.baseWorldReleaseId,
  );
  assert.equal(promoted.manifest.approvedVisuals.reviewStatus, "approved");
  assert.equal(
    promoted.manifest.approvedVisuals.publicationStatus,
    "staged-new-world-release",
  );
  const semantic = JSON.parse(assetBytes(promoted, "semantic-scene"));
  const tiles = JSON.parse(assetBytes(promoted, "world-tile-index"));
  assert.equal(semantic.releaseId, input.newWorldReleaseId);
  assert.equal(tiles.releaseId, input.newWorldReleaseId);
  const catalogue = JSON.parse(
    assetBytes(promoted, "approved-visual-catalogue"),
  );
  assert.equal(catalogue.worldReleaseId, input.newWorldReleaseId);
  assert.equal(catalogue.baseWorldReleaseId, bundle.baseWorldReleaseId);
  assert.equal(catalogue.entries[0].review.curatorId, input.curatorId);
  assert.equal(
    catalogue.entries[0].review.keySha256,
    authority.curator.publicKey.sha256,
  );
  assert.equal(
    catalogue.entries[0].review.approvedSha256,
    bundle.candidate.artifact.sha256,
  );
  assert.equal(
    catalogue.entries[0].evidence.provenanceSha256,
    bundle.provenanceSha256,
  );
  assert.deepEqual(
    assetBytes(promoted, catalogue.entries[0].provenanceArtifactId),
    bundle.provenanceBytes,
  );
  const reviewEvidence = JSON.parse(
    assetBytes(promoted, catalogue.entries[0].reviewEvidenceArtifactId),
  );
  assert.deepEqual(reviewEvidence.curator, {
    registryId: authority.registry.registryId,
    curatorId: authority.curator.curatorId,
    keySha256: authority.curator.publicKey.sha256,
  });
  assert.equal(
    JSON.stringify(reviewEvidence).includes(authority.curator.displayName),
    false,
  );
});

test("promotion CLI has no default reviewer or fixture path", async () => {
  const {
    readTrustedCuratorRegistry,
    run,
  } = require("../scripts/promote-approved-visual");
  const checkedRegistry = readTrustedCuratorRegistry();
  assert.equal(checkedRegistry.registryId, "vincity-world-visual-curators-v1");
  assert.deepEqual(checkedRegistry.curators, []);
  await assert.rejects(run(), {
    code: "missing_human_curator_attestation",
  });
});

test("reviewed staging rejects attestation symlink escapes", (t) => {
  const {
    readAttestation,
    worldDataRoot,
  } = require("../scripts/promote-approved-visual");
  const outside = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-attestation-outside-"),
  );
  const outsideFile = path.join(outside, "attestation.json");
  fs.writeFileSync(outsideFile, "{}\n");
  const linkedFile = path.join(
    worldDataRoot,
    `.attestation-file-link-${process.pid}.json`,
  );
  const linkedDirectory = path.join(
    worldDataRoot,
    `.attestation-dir-link-${process.pid}`,
  );
  fs.symlinkSync(outsideFile, linkedFile, "file");
  fs.symlinkSync(outside, linkedDirectory, "dir");
  t.after(() => {
    fs.rmSync(linkedFile, { force: true });
    fs.rmSync(linkedDirectory, { force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });
  assert.throws(() => readAttestation(linkedFile), {
    code: "unsafe_curator_attestation_path",
  });
  assert.throws(
    () => readAttestation(path.join(linkedDirectory, "attestation.json")),
    { code: "unsafe_curator_attestation_path" },
  );
});

test("attestation and registry readers reject symbolic-link roots and paths", (t) => {
  const {
    readPlainJsonBelowRoot,
    readTrustedCuratorRegistry,
    worldDataRoot,
  } = require("../scripts/promote-approved-visual");
  const actualRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-review-root-"),
  );
  const rootFile = path.join(actualRoot, "review.json");
  fs.writeFileSync(rootFile, "{}\n");
  const linkedRoot = `${actualRoot}-link`;
  fs.symlinkSync(actualRoot, linkedRoot, "dir");
  const registryLink = path.join(
    worldDataRoot,
    `.trusted-curator-registry-link-${process.pid}.json`,
  );
  fs.symlinkSync(rootFile, registryLink, "file");
  t.after(() => {
    fs.rmSync(linkedRoot, { force: true });
    fs.rmSync(registryLink, { force: true });
    fs.rmSync(actualRoot, { recursive: true, force: true });
  });

  assert.throws(
    () =>
      readPlainJsonBelowRoot({
        root: linkedRoot,
        candidatePath: path.join(linkedRoot, "review.json"),
        label: "curator attestation",
        maximumBytes: 1024,
      }),
    { code: "unsafe_curator_attestation_path" },
  );
  assert.throws(
    () => readTrustedCuratorRegistry(registryLink, sha256(Buffer.from("{}\n"))),
    { code: "unsafe_trusted_curator_registry_path" },
  );
});

test("reviewed staging rejects a symbolic-link output parent", (t) => {
  const { stagingRoot } = require("../scripts/promote-approved-visual");
  const {
    assertDirectoryPathHasNoSymlinks,
  } = require("../scripts/build-world");
  const outside = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-review-stage-outside-"),
  );
  fs.mkdirSync(stagingRoot, { recursive: true });
  const linkedComponent = path.join(
    stagingRoot,
    `.review-stage-link-${process.pid}`,
  );
  fs.symlinkSync(outside, linkedComponent, "dir");
  t.after(() => {
    fs.rmSync(linkedComponent, { force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });
  assert.throws(
    () =>
      assertDirectoryPathHasNoSymlinks(
        path.join(linkedComponent, "release", "pack"),
        "Reviewed visual staging root",
      ),
    { code: "unsafe_generated_output_path" },
  );
});

test("content-addressed staging rechecks exact existing bytes and rejects links", (t) => {
  const { writeContentAddressed } = require("../scripts/build-world");
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-content-addressed-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const expectedBytes = Buffer.from("immutable reviewed visual bytes", "utf8");
  const destination = path.join(root, `${sha256(expectedBytes)}.json`);
  assert.equal(writeContentAddressed(destination, expectedBytes), true);
  assert.equal(writeContentAddressed(destination, expectedBytes), false);

  fs.writeFileSync(destination, "conflicting bytes");
  assert.throws(() => writeContentAddressed(destination, expectedBytes), {
    code: "content_addressed_object_conflict",
  });

  fs.rmSync(destination);
  const target = path.join(root, "target.json");
  fs.writeFileSync(target, expectedBytes);
  fs.symlinkSync(target, destination, "file");
  assert.throws(() => writeContentAddressed(destination, expectedBytes), {
    code: "unsafe_content_addressed_object",
  });
});

test("visual review JSON Schemas are executable and malformed schemas fail closed", async () => {
  const {
    assertJsonSchema,
    defineJsonSchema,
    loadJsonSchema,
    validateJsonSchema,
  } = await import("../src/world/generation/jsonSchemaValidation.mjs");
  const schemaRoot = path.join(projectRoot, "src/world/generation/schemas");
  const schemaFiles = [
    "trusted-curator-registry.schema.json",
    "visual-review-attestation.schema.json",
    "visual-manifest-extension.schema.json",
    "visual-catalogue.schema.json",
    "visual-evidence.schema.json",
  ];
  const schemas = schemaFiles.map((filename) =>
    loadJsonSchema(pathToFileURL(path.join(schemaRoot, filename))),
  );
  assert.equal(schemas.every(Object.isFrozen), true);
  assert.deepEqual(
    validateJsonSchema(schemas[0], {
      schemaVersion: 1,
      registryId: "vincity-world-visual-curators-v1",
      curators: [],
    }),
    { valid: true, errors: [] },
  );
  assert.throws(
    () =>
      assertJsonSchema(
        schemas[0],
        {
          schemaVersion: 1,
          registryId: "vincity-world-visual-curators-v1",
          curators: [],
          untrusted: true,
        },
        { code: "invalid_registry_contract", label: "Registry" },
      ),
    { code: "invalid_registry_contract" },
  );

  const dialect = "https://json-schema.org/draft/2020-12/schema";
  const validSchema = {
    $schema: dialect,
    $id: "https://vincity.invalid/schemas/test.schema.json",
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: { name: { type: "string", minLength: 1 } },
  };
  assert.equal(Object.isFrozen(defineJsonSchema(validSchema)), true);
  const malformed = [
    { ...validSchema, unsupportedKeyword: true },
    { ...validSchema, enum: "not-an-array" },
    { ...validSchema, minItems: -1 },
    { ...validSchema, maxLength: 1.5 },
    { ...validSchema, uniqueItems: "true" },
    { ...validSchema, required: ["missing"] },
    { ...validSchema, pattern: "[" },
    { ...validSchema, type: [] },
    { ...validSchema, oneOf: [] },
    { ...validSchema, $ref: "#/$defs/missing" },
    { ...validSchema, additionalProperties: 7 },
    { ...validSchema, format: "email" },
    { ...validSchema, minimum: Number.POSITIVE_INFINITY },
  ];
  for (const candidate of malformed) {
    assert.throws(() => defineJsonSchema(candidate), {
      code: "invalid_json_schema",
    });
  }
});
