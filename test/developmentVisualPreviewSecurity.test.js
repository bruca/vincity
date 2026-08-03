const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const test = require("node:test");

const RELEASE_ID = "nha-trang-core-v1";
const FEATURE_ID = "osm-way-776833646-building";
const SECOND_FEATURE_ID = "osm-way-776833647-building";
const VISUAL_ID = "development-building-776833646-preview-v1";
const GLB_BYTES = Buffer.from("deterministic development GLB fixture", "utf8");

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function clone(value) {
  return structuredClone(value);
}

function artifact(id, mediaType, bytes, extension) {
  const sha256 = digest(bytes);
  return {
    id,
    mediaType,
    digest: `sha256:${sha256}`,
    bytes: bytes.byteLength,
    url: `objects/${sha256}.${extension}`,
  };
}

function building(featureId, offsetX = 0) {
  return {
    id: featureId,
    kind: "building",
    localGeometry: [
      { x: offsetX, y: 0, z: 0 },
      { x: offsetX + 10, y: 0, z: 0 },
      { x: offsetX + 10, y: 0, z: 10 },
      { x: offsetX, y: 0, z: 10 },
      { x: offsetX, y: 0, z: 0 },
    ],
    properties: { heightM: 6 },
  };
}

function semantic(features = [building(FEATURE_ID)]) {
  return {
    schemaVersion: 1,
    releaseId: RELEASE_ID,
    coordinateSystem: {
      gameplayCrs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
      origin: {
        crs: "EPSG:32649",
        eastingM: 300_000,
        northingM: 1_350_000,
      },
    },
    features,
  };
}

function candidateBounds(offsetX = 0) {
  return {
    crs: "EPSG:32649",
    minEastingM: 300_001 + offsetX,
    minNorthingM: 1_349_991,
    minElevationM: 0,
    maxEastingM: 300_009 + offsetX,
    maxNorthingM: 1_349_999,
    maxElevationM: 6,
  };
}

function developmentArtifacts({
  suffix = "776833646-preview-v1",
  glbBytes = GLB_BYTES,
  featureId = FEATURE_ID,
  visualId = VISUAL_ID,
  offsetX = 0,
} = {}) {
  const artifactSha256 = digest(glbBytes);
  const bounds = candidateBounds(offsetX);
  const validationBytes = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      status: "pass",
      artifactSha256,
      validator: {
        id: "KhronosGroup glTF-Validator",
        version: "2.0.0-dev.3.10",
        errors: 0,
        warnings: 0,
        infos: 0,
      },
      limits: {
        maxBytes: 2 * 1024 * 1024,
        maxTriangles: 20_000,
        maxMaterials: 8,
        maxTextures: 8,
      },
      observed: {
        bytes: glbBytes.byteLength,
        triangleCount: 1,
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
        fileSafety: "pass",
        similarity: "pass",
        privacy: "pass",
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
    }),
    "utf8",
  );
  const model = artifact(
    `development-visual-building-${suffix}`,
    "model/gltf-binary",
    glbBytes,
    "glb",
  );
  const validation = artifact(
    `development-visual-validation-${suffix}`,
    "application/json",
    validationBytes,
    "visual-validation.json",
  );
  const inputRights = [
    {
      inputId: `synthetic-constraint-${suffix}`,
      sha256: digest(Buffer.from(`synthetic-constraint:${suffix}`, "utf8")),
      rightsBasis: "synthetic",
      licenseId: "project-original",
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
  ];
  const request = {
    schemaVersion: 1,
    requestId: `development-building-request-${suffix}`,
    envelope: {
      crs: "EPSG:32649",
      minEastingM: 300_000 + offsetX,
      minNorthingM: 1_349_990,
      minElevationM: 0,
      maxEastingM: 300_010 + offsetX,
      maxNorthingM: 1_350_000,
      maxElevationM: 6.1,
    },
    assetKind: "generic-building-visual",
    brief:
      "Create a generic deterministic development building visual using only synthetic inputs.",
    contentPolicy: {
      generic: true,
      branded: false,
      exactReplica: false,
    },
    inputRights,
  };
  const candidate = {
    schemaVersion: 1,
    candidateId: `${visualId}-candidate`,
    requestId: request.requestId,
    generator: {
      kind: "procedural",
      providerId: "vincity-deterministic-building-visual",
      modelId: null,
      version: "1.0.0",
    },
    promptOrRecipeSha256: digest(
      Buffer.from(`development-recipe:${suffix}`, "utf8"),
    ),
    inputRights,
    outputLicense: {
      id: "project-original",
      rightsReviewed: true,
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
    },
    seed: `development-security-${suffix}`,
    artifact: {
      mediaType: "model/gltf-binary",
      sha256: artifactSha256,
      bytes: glbBytes.byteLength,
      bounds,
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
  const technicalValidation = {
    status: "pass",
    sha256: validation.digest.slice("sha256:".length),
  };
  const review = {
    status: "pending",
    reviewerId: null,
    reviewedAt: null,
    approvedSha256: null,
  };
  const publication = {
    status: "not-published",
    worldReleaseId: null,
  };
  const provenanceBytes = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      worldReleaseId: RELEASE_ID,
      featureId,
      canonicalConstraintSha256: digest(
        Buffer.from(`canonical-constraint:${featureId}`, "utf8"),
      ),
      request,
      candidate,
      technicalValidation,
      review,
      publication,
      limitations: [
        "Synthetic security fixture only; no human approval or publication is represented.",
      ],
    }),
    "utf8",
  );
  return {
    model,
    validation,
    provenance: artifact(
      `development-visual-provenance-${suffix}`,
      "application/json",
      provenanceBytes,
      "visual-provenance.json",
    ),
    validationBytes,
    provenanceBytes,
    bounds,
    technicalValidation,
  };
}

const DEFAULT_ARTIFACTS = developmentArtifacts();

function releaseDescriptors(descriptors) {
  return [descriptors.model, descriptors.validation, descriptors.provenance];
}

function catalogueEntry({
  featureId = FEATURE_ID,
  visualId = VISUAL_ID,
  offsetX = 0,
  descriptors = DEFAULT_ARTIFACTS,
} = {}) {
  const candidateSha256 = descriptors.model.digest.slice("sha256:".length);
  return {
    visualId,
    featureId,
    kind: "building-exterior",
    presentation: "overlay-canonical-mock",
    artifactId: descriptors.model.id,
    validationArtifactId: descriptors.validation.id,
    provenanceArtifactId: descriptors.provenance.id,
    anchor: {
      crs: "EPSG:32649",
      eastingM: 300_005 + offsetX,
      northingM: 1_349_995,
      elevationM: 0,
    },
    bounds: clone(descriptors.bounds),
    candidate: {
      candidateId: `${visualId}-candidate`,
      sha256: candidateSha256,
      status: "technical-validation-passed",
    },
    technicalValidation: clone(descriptors.technicalValidation),
    review: {
      status: "pending",
      reviewerId: null,
      reviewedAt: null,
      approvedSha256: null,
    },
    publication: {
      status: "not-published",
      worldReleaseId: null,
    },
    labels: {
      vi: "Bản xem trước kỹ thuật — chưa được duyệt",
      en: "Technical preview — not approved",
    },
  };
}

function catalogue(entries = [catalogueEntry()]) {
  return {
    schemaVersion: 1,
    worldReleaseId: RELEASE_ID,
    developmentOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    coordinateSystem: {
      crs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
    },
    entries,
  };
}

function releaseManifest({
  entries = [catalogueEntry()],
  catalogueBytes,
  releaseArtifacts = releaseDescriptors(DEFAULT_ARTIFACTS),
  artifacts,
} = {}) {
  const document = catalogue(entries);
  const bytes = catalogueBytes ?? Buffer.from(JSON.stringify(document), "utf8");
  return {
    manifest: {
      schemaVersion: 1,
      releaseId: RELEASE_ID,
      status: "preview",
      developmentVisualPreview: {
        schemaVersion: 1,
        developmentOnly: true,
        catalogueArtifactId: "development-visual-catalogue",
        reviewStatus: "pending",
        publicationStatus: "not-published",
      },
      artifacts: artifacts ?? [
        artifact(
          "development-visual-catalogue",
          "application/json",
          bytes,
          "visual-catalogue.json",
        ),
        ...releaseArtifacts.map(clone),
      ],
    },
    catalogue: document,
    catalogueBytes: bytes,
  };
}

function fakeContainer(name) {
  const calls = [];
  return {
    name,
    calls,
    rootNodes: [{ position: { x: 0, y: 0, z: 0 } }],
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

test("development visual validation binds preview, semantic target, envelope, and exact manifest artifact", async () => {
  const { validateDevelopmentVisualCatalogue } =
    await import("../src/client/babylonDevelopmentVisualPreview.mjs");
  const fixture = releaseManifest();
  const preview = validateDevelopmentVisualCatalogue({
    manifest: fixture.manifest,
    catalogue: fixture.catalogue,
    semantic: semantic(),
  });

  assert.equal(preview.worldReleaseId, RELEASE_ID);
  assert.equal(preview.developmentOnly, true);
  assert.equal(preview.entries[0].featureId, FEATURE_ID);
  assert.equal(Object.isFrozen(preview), true);
  assert.equal(Object.isFrozen(preview.entries[0].candidate), true);

  const rejected = [
    {
      name: "another release",
      mutate({ catalogue: input }) {
        input.worldReleaseId = "nha-trang-core-v0";
      },
      pattern: /does not match the active preview/,
    },
    {
      name: "publication-shaped catalogue",
      mutate({ catalogue: input }) {
        input.developmentOnly = false;
      },
      pattern: /does not match the active preview/,
    },
    {
      name: "catalogue claims completed review",
      mutate({ catalogue: input }) {
        input.reviewStatus = "approved";
      },
      pattern: /does not match the active preview/,
    },
    {
      name: "catalogue claims publication",
      mutate({ catalogue: input }) {
        input.publicationStatus = "published";
      },
      pattern: /does not match the active preview/,
    },
    {
      name: "unknown semantic target",
      mutate({ catalogue: input }) {
        input.entries[0].featureId = "osm-way-missing-building";
      },
      pattern: /targets an unknown feature/,
    },
    {
      name: "non-building semantic target",
      mutate({ semantic: input }) {
        input.features[0].kind = "place";
      },
      pattern: /not a valid building/,
    },
    {
      name: "geometry outside the canonical envelope",
      mutate({ catalogue: input }) {
        input.entries[0].bounds.maxEastingM = 300_020;
      },
      pattern: /exceeds its canonical building envelope/,
    },
    {
      name: "anchor outside declared candidate bounds",
      mutate({ catalogue: input }) {
        input.entries[0].anchor.eastingM = 300_000;
      },
      pattern: /anchor outside its bounds/,
    },
    {
      name: "candidate hash not equal to exact GLB bytes",
      mutate({ catalogue: input }) {
        input.entries[0].candidate.sha256 = "a".repeat(64);
      },
      pattern: /candidate hash does not match its exact bytes/,
    },
    {
      name: "fabricated human approval",
      mutate({ catalogue: input }) {
        input.entries[0].review = {
          status: "approved",
          reviewerId: "fake-curator",
          reviewedAt: "2026-08-02T18:00:00Z",
          approvedSha256: input.entries[0].candidate.sha256,
        };
      },
      pattern: /must remain pending human review/,
    },
    {
      name: "automatic publication claim",
      mutate({ catalogue: input }) {
        input.entries[0].publication = {
          status: "published",
          worldReleaseId: RELEASE_ID,
        };
      },
      pattern: /must remain unpublished/,
    },
    {
      name: "technical-validation status weakened",
      mutate({ catalogue: input }) {
        input.entries[0].technicalValidation.status = "review";
      },
      pattern: /unsupported technical gate results/,
    },
    {
      name: "validation report hash is not the release artifact hash",
      mutate({ catalogue: input }) {
        input.entries[0].technicalValidation.sha256 = "c".repeat(64);
      },
      pattern: /unsupported technical gate results/,
    },
    {
      name: "candidate status masquerades as approval",
      mutate({ catalogue: input }) {
        input.entries[0].candidate.status = "approved";
      },
      pattern: /invalid candidate metadata/,
    },
    {
      name: "provenance report omitted",
      mutate({ manifest: input, catalogue: inputCatalogue }) {
        input.artifacts = input.artifacts.filter(
          ({ id }) => id !== inputCatalogue.entries[0].provenanceArtifactId,
        );
      },
      pattern: /must declare exactly one/,
    },
    {
      name: "provenance joins the validation report instead of its own object",
      mutate({ catalogue: input }) {
        input.entries[0].provenanceArtifactId =
          input.entries[0].validationArtifactId;
      },
      pattern: /artifact descriptor is invalid/,
    },
    {
      name: "unreleased GLB",
      mutate({ manifest: input }) {
        input.artifacts = input.artifacts.filter(
          ({ id }) => id === "development-visual-catalogue",
        );
      },
      pattern: /must declare exactly one/,
    },
    {
      name: "ambiguous duplicate release artifact",
      mutate({ manifest: input }) {
        input.artifacts.push(clone(input.artifacts[1]));
      },
      pattern: /must declare exactly one/,
    },
  ];

  for (const scenario of rejected) {
    const input = {
      manifest: clone(fixture.manifest),
      catalogue: clone(fixture.catalogue),
      semantic: clone(semantic()),
    };
    scenario.mutate(input);
    assert.throws(
      () => validateDevelopmentVisualCatalogue(input),
      scenario.pattern,
      scenario.name,
    );
  }
});

test("development visual catalogue and GLB are hashed before parsing or Babylon decode", async () => {
  const {
    fetchVerifiedDevelopmentVisualArtifact,
    fetchVerifiedDevelopmentVisualCatalogue,
    fetchVerifiedDevelopmentVisualEvidenceArtifact,
  } = await import("../src/client/babylonDevelopmentVisualPreview.mjs");
  const fixture = releaseManifest();
  const requested = [];
  const verified = await fetchVerifiedDevelopmentVisualCatalogue({
    manifest: fixture.manifest,
    manifestUrl: "./world/manifest.json",
    semantic: semantic(),
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    fetchImpl: async (url, options) => {
      requested.push({ url, options });
      return new Response(fixture.catalogueBytes);
    },
  });
  assert.equal(verified.entries[0].featureId, FEATURE_ID);
  assert.deepEqual(requested, [
    {
      url: `https://vincity.test/game/world/${fixture.manifest.artifacts[0].url}`,
      options: { cache: "force-cache" },
    },
  ]);

  const glb = await fetchVerifiedDevelopmentVisualArtifact({
    manifest: fixture.manifest,
    manifestUrl: "./world/manifest.json",
    artifactId: fixture.manifest.artifacts[1].id,
    baseUrl: "https://vincity.test/game/",
    cryptoImpl: webcrypto,
    fetchImpl: async () => new Response(GLB_BYTES),
  });
  assert.deepEqual(Buffer.from(glb), GLB_BYTES);

  for (const [kind, descriptor, expectedBytes] of [
    [
      "validation",
      DEFAULT_ARTIFACTS.validation,
      DEFAULT_ARTIFACTS.validationBytes,
    ],
    [
      "provenance",
      DEFAULT_ARTIFACTS.provenance,
      DEFAULT_ARTIFACTS.provenanceBytes,
    ],
  ]) {
    const evidence = await fetchVerifiedDevelopmentVisualEvidenceArtifact({
      manifest: fixture.manifest,
      manifestUrl: "./world/manifest.json",
      artifactId: descriptor.id,
      kind,
      baseUrl: "https://vincity.test/game/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(expectedBytes),
    });
    assert.deepEqual(Buffer.from(evidence), expectedBytes);
  }

  const changedCatalogue = Buffer.from(fixture.catalogueBytes);
  changedCatalogue[changedCatalogue.length - 2] ^= 1;
  await assert.rejects(
    fetchVerifiedDevelopmentVisualCatalogue({
      manifest: fixture.manifest,
      manifestUrl: "./world/manifest.json",
      semantic: semantic(),
      baseUrl: "https://vincity.test/game/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(changedCatalogue),
    }),
    /SHA-256/,
  );

  const crossOrigin = clone(fixture.manifest);
  crossOrigin.artifacts[1].url = `https://evil.test/${crossOrigin.artifacts[1].digest.slice(7)}.glb`;
  await assert.rejects(
    fetchVerifiedDevelopmentVisualArtifact({
      manifest: crossOrigin,
      manifestUrl: "https://vincity.test/world/manifest.json",
      artifactId: crossOrigin.artifacts[1].id,
      baseUrl: "https://vincity.test/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(GLB_BYTES),
    }),
    /same-origin/,
  );

  const changedGlb = Buffer.from(GLB_BYTES);
  changedGlb[0] ^= 1;
  await assert.rejects(
    fetchVerifiedDevelopmentVisualArtifact({
      manifest: fixture.manifest,
      manifestUrl: "./world/manifest.json",
      artifactId: fixture.manifest.artifacts[1].id,
      baseUrl: "https://vincity.test/game/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(changedGlb),
    }),
    /SHA-256/,
  );

  const changedValidation = Buffer.from(DEFAULT_ARTIFACTS.validationBytes);
  changedValidation[0] ^= 1;
  await assert.rejects(
    fetchVerifiedDevelopmentVisualEvidenceArtifact({
      manifest: fixture.manifest,
      manifestUrl: "./world/manifest.json",
      artifactId: DEFAULT_ARTIFACTS.validation.id,
      kind: "validation",
      baseUrl: "https://vincity.test/game/",
      cryptoImpl: webcrypto,
      fetchImpl: async () => new Response(changedValidation),
    }),
    /SHA-256/,
  );

  assert.throws(
    () =>
      fetchVerifiedDevelopmentVisualEvidenceArtifact({
        manifest: fixture.manifest,
        manifestUrl: "./world/manifest.json",
        artifactId: DEFAULT_ARTIFACTS.provenance.id,
        kind: "approval",
        baseUrl: "https://vincity.test/game/",
        cryptoImpl: webcrypto,
        fetchImpl: async () => new Response(DEFAULT_ARTIFACTS.provenanceBytes),
      }),
    /evidence kind is unsupported/,
  );
});

test("malformed or mismatched evidence fails before model fetch and Babylon decode", async () => {
  const { createBabylonDevelopmentVisualPreview } =
    await import("../src/client/babylonDevelopmentVisualPreview.mjs");
  const fixture = releaseManifest();
  const parsedValidation = JSON.parse(
    DEFAULT_ARTIFACTS.validationBytes.toString("utf8"),
  );
  const parsedProvenance = JSON.parse(
    DEFAULT_ARTIFACTS.provenanceBytes.toString("utf8"),
  );
  const forgedApproval = clone(parsedProvenance);
  forgedApproval.candidate.approval = {
    status: "approved",
    reviewerId: "Synthetic External Curator",
    reviewedAt: "2026-08-02T18:00:00Z",
    approvedSha256: DEFAULT_ARTIFACTS.model.digest.slice("sha256:".length),
    notes: "Forged approval used only by this negative in-memory test.",
  };
  const scenarios = [
    {
      name: "invalid UTF-8 JSON validation evidence",
      validationBytes: Buffer.from([0xff]),
      provenanceBytes: DEFAULT_ARTIFACTS.provenanceBytes,
      pattern: /not valid UTF-8 JSON/,
    },
    {
      name: "validation evidence bound to another model",
      validationBytes: Buffer.from(
        JSON.stringify({ ...parsedValidation, artifactSha256: "a".repeat(64) }),
        "utf8",
      ),
      provenanceBytes: DEFAULT_ARTIFACTS.provenanceBytes,
      pattern: /validation binding failed/,
    },
    {
      name: "provenance evidence bound to another release",
      validationBytes: DEFAULT_ARTIFACTS.validationBytes,
      provenanceBytes: Buffer.from(
        JSON.stringify({
          ...parsedProvenance,
          worldReleaseId: "other-release",
        }),
        "utf8",
      ),
      pattern: /provenance binding failed/,
    },
    {
      name: "provenance evidence fabricates candidate approval",
      validationBytes: DEFAULT_ARTIFACTS.validationBytes,
      provenanceBytes: Buffer.from(JSON.stringify(forgedApproval), "utf8"),
      pattern: /candidate provenance failed/,
    },
  ];

  for (const scenario of scenarios) {
    const scene = { canonicalTileMarker: "must-remain" };
    let modelFetches = 0;
    let modelDecodes = 0;
    const loader = createBabylonDevelopmentVisualPreview({
      scene,
      manifest: fixture.manifest,
      manifestUrl: "./world/manifest.json",
      catalogue: fixture.catalogue,
      semantic: semantic(),
      fetchEvidence: async (_entry, kind) =>
        kind === "validation"
          ? scenario.validationBytes
          : scenario.provenanceBytes,
      fetchArtifact: async () => {
        modelFetches += 1;
        return GLB_BYTES;
      },
      loadContainer: async () => {
        modelDecodes += 1;
        return fakeContainer("must-not-load");
      },
    });

    const result = await loader.previewFeature(FEATURE_ID);
    assert.equal(result.status, "failed", scenario.name);
    assert.match(result.error.message, scenario.pattern, scenario.name);
    assert.equal(modelFetches, 0, scenario.name);
    assert.equal(modelDecodes, 0, scenario.name);
    assert.equal(scene.canonicalTileMarker, "must-remain", scenario.name);
    assert.equal(loader.getSnapshot().activeFeatureId, null, scenario.name);
    loader.dispose();
  }
});

test("offline or failed previews leave existing scene content intact and never render unknown candidates", async () => {
  const { createBabylonDevelopmentVisualPreview } =
    await import("../src/client/babylonDevelopmentVisualPreview.mjs");
  const firstDescriptors = DEFAULT_ARTIFACTS;
  const secondBytes = Buffer.from("second development GLB fixture", "utf8");
  const secondDescriptors = developmentArtifacts({
    suffix: "776833647-preview-v1",
    glbBytes: secondBytes,
    featureId: SECOND_FEATURE_ID,
    visualId: "development-building-776833647-preview-v1",
    offsetX: 20,
  });
  const entries = [
    catalogueEntry({ descriptors: firstDescriptors }),
    catalogueEntry({
      featureId: SECOND_FEATURE_ID,
      visualId: "development-building-776833647-preview-v1",
      offsetX: 20,
      descriptors: secondDescriptors,
    }),
  ];
  const fixture = releaseManifest({
    entries,
    releaseArtifacts: [
      ...releaseDescriptors(firstDescriptors),
      ...releaseDescriptors(secondDescriptors),
    ],
  });
  const baseScene = { canonicalTileMarker: "must-remain" };
  const containers = [];
  const fetches = [];
  const steps = [];
  const evidenceByFeature = new Map([
    [FEATURE_ID, firstDescriptors],
    [SECOND_FEATURE_ID, secondDescriptors],
  ]);
  const loader = createBabylonDevelopmentVisualPreview({
    scene: baseScene,
    manifest: fixture.manifest,
    manifestUrl: "./world/manifest.json",
    catalogue: fixture.catalogue,
    semantic: semantic([building(FEATURE_ID), building(SECOND_FEATURE_ID, 20)]),
    fetchEvidence: async (entry, kind) => {
      steps.push(`${entry.featureId}:${kind}`);
      const evidence = evidenceByFeature.get(entry.featureId);
      return kind === "validation"
        ? evidence.validationBytes
        : evidence.provenanceBytes;
    },
    fetchArtifact: async (entry) => {
      fetches.push(entry.featureId);
      steps.push(`${entry.featureId}:model`);
      if (entry.featureId === SECOND_FEATURE_ID) {
        throw new TypeError("offline");
      }
      return GLB_BYTES.buffer.slice(
        GLB_BYTES.byteOffset,
        GLB_BYTES.byteOffset + GLB_BYTES.byteLength,
      );
    },
    loadContainer: async (_bytes, _scene, entry) => {
      steps.push(`${entry.featureId}:decode`);
      const container = fakeContainer(entry.visualId);
      containers.push(container);
      return container;
    },
  });

  const unavailable = await loader.previewFeature("pending-upload-candidate");
  assert.equal(unavailable.status, "unavailable");
  assert.deepEqual(fetches, []);
  assert.deepEqual(containers, []);

  const visible = await loader.previewFeature(FEATURE_ID);
  assert.equal(visible.status, "visible");
  assert.deepEqual(containers[0].calls, ["add"]);
  assert.equal(loader.getSnapshot().activeFeatureId, FEATURE_ID);
  assert.ok(
    steps.indexOf(`${FEATURE_ID}:model`) >
      steps.indexOf(`${FEATURE_ID}:validation`),
  );
  assert.ok(
    steps.indexOf(`${FEATURE_ID}:model`) >
      steps.indexOf(`${FEATURE_ID}:provenance`),
  );
  assert.ok(
    steps.indexOf(`${FEATURE_ID}:decode`) >
      steps.indexOf(`${FEATURE_ID}:model`),
  );

  const failed = await loader.previewFeature(SECOND_FEATURE_ID);
  assert.equal(failed.status, "failed");
  assert.equal(loader.getSnapshot().state, "degraded");
  assert.equal(loader.getSnapshot().activeFeatureId, FEATURE_ID);
  assert.deepEqual(containers[0].calls, ["add"]);
  assert.equal(baseScene.canonicalTileMarker, "must-remain");
  assert.deepEqual(fetches, [FEATURE_ID, SECOND_FEATURE_ID]);

  loader.dispose();
  assert.deepEqual(containers[0].calls, ["add", "remove", "dispose"]);
});
