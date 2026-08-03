const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const test = require("node:test");

let createBabylonCuratorVisualPreview;
let fetchVerifiedCuratorVisualCatalogue;
let validateCuratorVisualCatalogue;

test.before(async () => {
  ({
    createBabylonCuratorVisualPreview,
    fetchVerifiedCuratorVisualCatalogue,
    validateCuratorVisualCatalogue,
  } = await import("../src/client/babylonCuratorVisualPreview.mjs"));
});

const RELEASE_ID = "nha-trang-core-v2";
const PACK_ID = "nha-trang-downtown-northwest-preview";
const FEATURE_ID = "osm-way-1050183741-building";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function glbBytes(extra = {}) {
  const document = {
    asset: { version: "2.0", generator: "Vincity curator fixture" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }],
      },
    ],
    accessors: [
      { type: "VEC3", count: 4, min: [-4, 0, -4], max: [4, 6, 4] },
      { type: "SCALAR", count: 6 },
    ],
    extras: {
      origin: {
        crs: "EPSG:32649",
        eastingM: 300_005,
        northingM: 1_349_995,
        elevationM: 0,
      },
      featureBinding: {
        featureId: FEATURE_ID,
        presentation: "overlay-canonical-mock",
        canonicalGeographyMutation: false,
      },
      visualInfluence: {
        kind: "licensed-street-imagery-derived-generic-cues",
        sourceRegistryId: "kartaview-street-imagery",
        providerId: "kartaview",
        licenseId: "CC-BY-SA-4.0",
        attribution: "© Grab and KartaView Contributors",
        inputMode: "muted-palette-and-coarse-rhythm-only",
        sourcePixelsEmbedded: false,
        exactFacadeReconstruction: false,
        privateSourceMetadataEmbedded: false,
      },
      curatorPreview: {
        developmentOnly: true,
        inspectionOnly: true,
        reviewStatus: "pending",
        publicationStatus: "not-published",
        normalization: {
          id: "licensed-curator-preview-redaction",
          version: "1.0.0",
        },
      },
      ...extra,
    },
  };
  const source = Buffer.from(JSON.stringify(document), "utf8");
  const padding = (4 - (source.length % 4)) % 4;
  const json = Buffer.concat([source, Buffer.alloc(padding, 0x20)]);
  const output = Buffer.alloc(20 + json.length);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(json.length, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  json.copy(output, 20);
  return output;
}

function artifact(id, mediaType, bytes, suffix) {
  const digest = sha256(bytes);
  return {
    id,
    mediaType,
    digest: `sha256:${digest}`,
    bytes: bytes.byteLength,
    url: `objects/${digest}.${suffix}`,
  };
}

function fixture({ model = glbBytes() } = {}) {
  const modelArtifact = artifact(
    "curator-preview-building-model",
    "model/gltf-binary",
    model,
    "glb",
  );
  const gates = {
    geometry: "pass",
    performance: "pass",
    fileSafety: "pass",
    privacy: "review",
    rights: "review",
    similarity: "review",
  };
  const review = {
    status: "pending",
    reviewerId: null,
    reviewedAt: null,
    approvedSha256: null,
  };
  const publication = { status: "not-published", worldReleaseId: null };
  const attribution = {
    text: "© Grab and KartaView Contributors",
    licenseId: "CC-BY-SA-4.0",
  };
  const candidateId = `curator-preview-${FEATURE_ID}-${sha256(model).slice(0, 12)}`;
  const report = {
    schemaVersion: 1,
    worldReleaseId: RELEASE_ID,
    packId: PACK_ID,
    featureId: FEATURE_ID,
    candidateId,
    artifactSha256: sha256(model),
    normalization: {
      id: "licensed-curator-preview-redaction",
      version: "1.0.0",
    },
    validator: {
      id: "KhronosGroup glTF-Validator",
      version: "2.0.0-dev.3.10",
      errors: 0,
      warnings: 0,
      infos: 0,
    },
    limits: {
      maxBytes: 2_097_152,
      maxTriangles: 10_000,
      maxMaterials: 8,
      maxTextures: 8,
    },
    observed: {
      bytes: model.byteLength,
      triangleCount: 2,
      drawCallCount: 1,
      materialCount: 1,
      textureCount: 0,
      imageCount: 0,
      animationCount: 0,
      skinCount: 0,
      cameraCount: 0,
    },
    gates: { ...gates },
    evidence: {
      coordinateFrame: "feature-anchor-local EPSG:32649",
      envelopeFit: "pass",
      externalResources: 0,
      sourcePixelsEmbedded: false,
      exactFacadeReconstruction: false,
      privateSourceMetadataEmbedded: false,
      canonicalGeographyMutation: false,
    },
    review: { ...review },
    publication: { ...publication },
    limitations: [
      "Local curator inspection only; no approval or publication is represented.",
    ],
    attribution: { ...attribution },
  };
  const reportBytes = Buffer.from(JSON.stringify(report), "utf8");
  const reportArtifact = artifact(
    "curator-preview-building-inspection",
    "application/json",
    reportBytes,
    "curator-inspection.json",
  );
  const bounds = {
    crs: "EPSG:32649",
    minEastingM: 300_001,
    minNorthingM: 1_349_991,
    minElevationM: 0,
    maxEastingM: 300_009,
    maxNorthingM: 1_349_999,
    maxElevationM: 6,
  };
  const entry = {
    visualId: "curator-preview-building-visual",
    featureId: FEATURE_ID,
    kind: "building-exterior",
    presentation: "overlay-canonical-mock",
    artifactId: modelArtifact.id,
    inspectionArtifactId: reportArtifact.id,
    anchor: {
      crs: "EPSG:32649",
      eastingM: 300_005,
      northingM: 1_349_995,
      elevationM: 0,
    },
    bounds,
    candidate: {
      candidateId,
      sha256: sha256(model),
      status: "inspection-only",
    },
    gates: { ...gates },
    review: { ...review },
    publication: { ...publication },
    labels: {
      vi: "Bản xem trước dành cho giám tuyển — chưa được duyệt",
      en: "Curator preview — not approved",
    },
    attribution: { ...attribution },
  };
  const catalogue = {
    schemaVersion: 1,
    worldReleaseId: RELEASE_ID,
    packId: PACK_ID,
    developmentOnly: true,
    inspectionOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    coordinateSystem: {
      crs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
    },
    entries: [entry],
  };
  const catalogueBytes = Buffer.from(JSON.stringify(catalogue), "utf8");
  const catalogueArtifact = artifact(
    "curator-visual-catalogue",
    "application/json",
    catalogueBytes,
    "curator-catalogue.json",
  );
  const manifest = {
    schemaVersion: 1,
    releaseId: RELEASE_ID,
    packId: PACK_ID,
    status: "preview",
    curatorVisualPreview: {
      schemaVersion: 1,
      developmentOnly: true,
      inspectionOnly: true,
      reviewStatus: "pending",
      publicationStatus: "not-published",
      catalogueArtifactId: "curator-visual-catalogue",
    },
    artifacts: [catalogueArtifact, modelArtifact, reportArtifact],
  };
  const semantic = {
    schemaVersion: 1,
    releaseId: RELEASE_ID,
    packId: PACK_ID,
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
        id: FEATURE_ID,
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
    catalogueBytes,
    entry,
    manifest,
    model,
    report,
    reportBytes,
    semantic,
  };
}

function container() {
  const calls = [];
  return {
    calls,
    rootNodes: [{ position: { x: 0, y: 0, z: 0 } }],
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

test("catalogue admits only the explicit pending curator inspection lifecycle", () => {
  const input = fixture();
  assert.equal(
    validateCuratorVisualCatalogue(input).entries[0].featureId,
    FEATURE_ID,
  );

  const changed = structuredClone(input.catalogue);
  changed.entries[0].gates.privacy = "pass";
  assert.throws(
    () =>
      validateCuratorVisualCatalogue({
        manifest: input.manifest,
        catalogue: changed,
        semantic: input.semantic,
      }),
    /cannot claim approval/i,
  );
});

test("catalogue fetch is same-origin, content-addressed, and no-store", async () => {
  const input = fixture();
  const calls = [];
  const catalogue = await fetchVerifiedCuratorVisualCatalogue({
    manifest: input.manifest,
    manifestUrl: "./worlds/review/manifest.json",
    semantic: input.semantic,
    cryptoImpl: webcrypto,
    baseUrl: "https://vincity.test/game/",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(input.catalogueBytes, { status: 200 });
    },
  });
  assert.equal(catalogue.entries.length, 1);
  assert.deepEqual(calls, [
    {
      url: `https://vincity.test/game/worlds/review/${input.manifest.artifacts[0].url}`,
      options: { cache: "no-store", credentials: "same-origin" },
    },
  ]);
});

test("candidate report and GLB load only after an explicit preview call", async () => {
  const input = fixture();
  const rendered = container();
  const calls = [];
  const preview = createBabylonCuratorVisualPreview({
    scene: {},
    manifest: input.manifest,
    manifestUrl: "./worlds/review/manifest.json",
    catalogue: input.catalogue,
    semantic: input.semantic,
    fetchInspection: async () => {
      calls.push("inspection");
      return input.reportBytes;
    },
    fetchModel: async () => {
      calls.push("model");
      return input.model;
    },
    loadContainer: async () => {
      calls.push("decode");
      return rendered;
    },
  });

  assert.deepEqual(calls, []);
  assert.equal(preview.getSnapshot().state, "ready");
  assert.equal(
    preview.getCuratorVisualForFeature(FEATURE_ID).reviewStatus,
    "pending",
  );

  const result = await preview.previewFeature(FEATURE_ID);
  assert.equal(result.status, "visible");
  assert.deepEqual(calls, ["inspection", "model", "decode"]);
  assert.deepEqual(rendered.calls, ["add"]);
  assert.equal(rendered.rootNodes[0].position.x, 5);
  assert.equal(rendered.rootNodes[0].position.z, 5);
  assert.equal(rendered.materials[0].zOffset, -1);

  preview.clear();
  assert.deepEqual(rendered.calls, ["add", "remove", "dispose"]);
});

test("a failed inspection report blocks every model request", async () => {
  const input = fixture();
  const unsafeReport = structuredClone(input.report);
  unsafeReport.gates.privacy = "pass";
  let modelRequests = 0;
  const preview = createBabylonCuratorVisualPreview({
    scene: {},
    manifest: input.manifest,
    manifestUrl: "./worlds/review/manifest.json",
    catalogue: input.catalogue,
    semantic: input.semantic,
    fetchInspection: async () =>
      Buffer.from(JSON.stringify(unsafeReport), "utf8"),
    fetchModel: async () => {
      modelRequests += 1;
      return input.model;
    },
    loadContainer: async () => container(),
  });
  const result = await preview.previewFeature(FEATURE_ID);
  assert.equal(result.status, "failed");
  assert.equal(modelRequests, 0);
  assert.match(result.error.message, /cannot claim approval/i);
});

test("normalized GLB rejects indirect private source linkage before decode", async () => {
  const unsafeModel = glbBytes({ sourceItemId: "private-source-item" });
  const input = fixture({ model: unsafeModel });
  let decoded = false;
  const preview = createBabylonCuratorVisualPreview({
    scene: {},
    manifest: input.manifest,
    manifestUrl: "./worlds/review/manifest.json",
    catalogue: input.catalogue,
    semantic: input.semantic,
    fetchInspection: async () => input.reportBytes,
    fetchModel: async () => input.model,
    loadContainer: async () => {
      decoded = true;
      return container();
    },
  });
  const result = await preview.previewFeature(FEATURE_ID);
  assert.equal(result.status, "failed");
  assert.equal(decoded, false);
  assert.match(result.error.message, /unsupported source data/i);
});
