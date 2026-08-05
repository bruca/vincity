const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const test = require("node:test");

let createBabylonDevelopmentVisualPreview;

test.before(async () => {
  ({ createBabylonDevelopmentVisualPreview } =
    await import("../src/client/babylonDevelopmentVisualPreview.mjs"));
});

const releaseId = "nha-trang-core-v1";
const featureId = "osm-way-776833646-building";
const visualId = "development-building-preview-v1";
const modelBytes = Buffer.from("deterministic development GLB fixture");

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function artifact(id, mediaType, bytes, suffix) {
  const sha256 = digest(bytes);
  return {
    id,
    mediaType,
    digest: `sha256:${sha256}`,
    bytes: bytes.byteLength,
    url: `objects/${sha256}.${suffix}`,
  };
}

function fixture() {
  const bounds = {
    crs: "EPSG:32649",
    minEastingM: 300_001,
    minNorthingM: 1_349_991,
    minElevationM: 0,
    maxEastingM: 300_009,
    maxNorthingM: 1_349_999,
    maxElevationM: 6,
  };
  const inputRights = [
    {
      inputId: "synthetic-development-brief-v1",
      sha256: "a".repeat(64),
      rightsBasis: "synthetic",
      licenseId: "project-original",
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
  ];
  const request = {
    schemaVersion: 1,
    requestId: "development-building-request-v1",
    envelope: { ...bounds },
    assetKind: "generic-building-exterior",
    brief: "Create an original generic technical building skin.",
    contentPolicy: { generic: true, branded: false, exactReplica: false },
    inputRights,
  };
  const modelSha256 = digest(modelBytes);
  const candidate = {
    schemaVersion: 1,
    candidateId: "development-building-candidate-v1",
    requestId: request.requestId,
    generator: {
      kind: "procedural",
      providerId: "vincity-development-facade",
      modelId: null,
      version: "1.0.0",
    },
    promptOrRecipeSha256: "b".repeat(64),
    inputRights,
    outputLicense: {
      id: "project-original",
      rightsReviewed: true,
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
    },
    seed: "development-preview-seed-v1",
    artifact: {
      mediaType: "model/gltf-binary",
      sha256: modelSha256,
      bytes: modelBytes.byteLength,
      bounds: { ...bounds },
    },
    validation: {
      geometry: "pass",
      performance: "pass",
      similarity: "pass",
      privacy: "pass",
      fileSafety: "pass",
    },
    approval: {
      status: "pending",
      reviewerId: null,
      reviewedAt: null,
      approvedSha256: null,
      notes: null,
    },
  };
  const validation = {
    schemaVersion: 1,
    status: "pass",
    artifactSha256: modelSha256,
    validator: {
      id: "KhronosGroup glTF-Validator",
      version: "2.0.0-dev.3.10",
      errors: 0,
      warnings: 0,
      infos: 1,
    },
    limits: {
      maxBytes: 2_097_152,
      maxTriangles: 20_000,
      maxMaterials: 8,
      maxTextures: 8,
    },
    observed: {
      bytes: modelBytes.byteLength,
      triangleCount: 12,
      drawCallCount: 1,
      materialCount: 1,
      textureCount: 0,
      imageCount: 0,
      animationCount: 0,
      skinCount: 0,
      cameraCount: 0,
    },
    gates: {
      geometry: "pass",
      performance: "pass",
      similarity: "pass",
      privacy: "pass",
      fileSafety: "pass",
    },
    evidence: {
      coordinateFrame: "feature-anchor-local EPSG:32649",
      envelopeFit: "pass",
      externalResources: 0,
      inputMedia: 0,
      embeddedPersonalData: 0,
      brandedReferences: 0,
      canonicalGeographyMutation: false,
      similarityBasis:
        "Original deterministic code-only recipe with no image, model, or facade reference input.",
      privacyBasis:
        "No uploaded or personal media is consumed by this deterministic candidate recipe.",
    },
  };
  const validationBytes = Buffer.from(JSON.stringify(validation));
  const technicalValidation = {
    status: "pass",
    sha256: digest(validationBytes),
  };
  const review = {
    status: "pending",
    reviewerId: null,
    reviewedAt: null,
    approvedSha256: null,
  };
  const publication = { status: "not-published", worldReleaseId: null };
  const provenance = {
    schemaVersion: 1,
    worldReleaseId: releaseId,
    featureId,
    canonicalConstraintSha256: "c".repeat(64),
    request,
    candidate,
    technicalValidation,
    review,
    publication,
    limitations: [
      "Development-only technical candidate; human review is pending.",
    ],
  };
  const provenanceBytes = Buffer.from(JSON.stringify(provenance));
  const modelArtifact = artifact(
    "development-building-model-v1",
    "model/gltf-binary",
    modelBytes,
    "glb",
  );
  const validationArtifact = artifact(
    "development-building-validation-v1",
    "application/json",
    validationBytes,
    "visual-validation.json",
  );
  const provenanceArtifact = artifact(
    "development-building-provenance-v1",
    "application/json",
    provenanceBytes,
    "visual-provenance.json",
  );
  const entry = {
    visualId,
    featureId,
    kind: "building-exterior",
    presentation: "overlay-canonical-mock",
    artifactId: modelArtifact.id,
    validationArtifactId: validationArtifact.id,
    provenanceArtifactId: provenanceArtifact.id,
    anchor: {
      crs: "EPSG:32649",
      eastingM: 300_005,
      northingM: 1_349_995,
      elevationM: 0,
    },
    bounds,
    candidate: {
      candidateId: candidate.candidateId,
      sha256: modelSha256,
      status: "technical-validation-passed",
    },
    technicalValidation,
    review,
    publication,
    labels: {
      vi: "Bản xem trước kỹ thuật — chưa được duyệt",
      en: "Technical preview — not approved",
    },
  };
  const catalogue = {
    schemaVersion: 1,
    worldReleaseId: releaseId,
    developmentOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    coordinateSystem: {
      crs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
    },
    entries: [entry],
  };
  const catalogueBytes = Buffer.from(JSON.stringify(catalogue));
  const manifest = {
    schemaVersion: 1,
    releaseId,
    status: "preview",
    developmentVisualPreview: {
      schemaVersion: 1,
      developmentOnly: true,
      catalogueArtifactId: "development-visual-catalogue",
      reviewStatus: "pending",
      publicationStatus: "not-published",
    },
    artifacts: [
      artifact(
        "development-visual-catalogue",
        "application/json",
        catalogueBytes,
        "visual-catalogue.json",
      ),
      modelArtifact,
      validationArtifact,
      provenanceArtifact,
    ],
  };
  const semantic = {
    schemaVersion: 1,
    releaseId,
    coordinateSystem: {
      gameplayCrs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
      origin: {
        crs: "EPSG:32649",
        eastingM: 300_000,
        northingM: 1_350_000,
      },
    },
    features: [
      {
        id: featureId,
        kind: "building",
        localGeometry: [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
          { x: 10, y: 0, z: 10 },
          { x: 0, y: 0, z: 10 },
          { x: 0, y: 0, z: 0 },
        ],
        properties: { heightM: 6 },
      },
    ],
  };
  return {
    catalogue,
    entry,
    manifest,
    semantic,
    validationBytes,
    provenanceBytes,
  };
}

function fakeContainer() {
  const calls = [];
  return {
    calls,
    rootNodes: [{ position: { x: 1, y: 2, z: 3 } }],
    materials: [{ zOffset: 0, zOffsetUnits: 0 }],
    addAllToScene() {
      calls.push("add");
    },
    removeAllFromScene() {
      calls.push("remove");
    },
    dispose() {
      calls.push("dispose");
    },
  };
}

test("explicit development preview verifies evidence before decoding one GLB", async () => {
  const input = fixture();
  const container = fakeContainer();
  const calls = [];
  const changes = [];
  const presentationRoot = { name: "compact-city-root" };
  const preview = createBabylonDevelopmentVisualPreview({
    scene: {},
    manifest: input.manifest,
    manifestUrl: "manifest.json",
    catalogue: input.catalogue,
    semantic: input.semantic,
    fetchEvidence: async (_entry, kind) => {
      calls.push(`evidence:${kind}`);
      return kind === "validation"
        ? input.validationBytes
        : input.provenanceBytes;
    },
    fetchArtifact: async (entry) => {
      calls.push("model");
      assert.equal(entry.candidate.sha256, digest(modelBytes));
      return modelBytes;
    },
    loadContainer: async (loadedBytes) => {
      calls.push("decode");
      assert.deepEqual(Buffer.from(loadedBytes), modelBytes);
      return container;
    },
    onChange: (snapshot) => changes.push(snapshot.state),
    presentationRoot,
  });

  assert.equal(preview.getSnapshot().state, "empty");
  assert.equal(
    preview.getDevelopmentVisualForFeature(featureId).reviewStatus,
    "pending",
  );
  assert.deepEqual(calls, []);

  const result = await preview.previewFeature(featureId);
  assert.equal(result.status, "visible");
  assert.deepEqual(calls, [
    "evidence:validation",
    "evidence:provenance",
    "model",
    "decode",
  ]);
  assert.deepEqual(container.rootNodes[0].position, { x: 6, y: 2, z: 8 });
  assert.equal(container.rootNodes[0].parent, presentationRoot);
  assert.equal(container.materials[0].zOffset, -1);
  assert.equal(container.materials[0].zOffsetUnits, -1);
  assert.equal(container.materials[0].disableDepthWrite, undefined);
  assert.deepEqual(container.calls, ["add"]);
  assert.deepEqual(changes, ["loading", "ready"]);

  assert.equal((await preview.previewFeature(featureId)).status, "visible");
  assert.equal(calls.filter((call) => call === "decode").length, 1);
  preview.clear();
  assert.deepEqual(container.calls, ["add", "remove", "dispose"]);
  assert.equal(preview.dispose().state, "disposed");
});
