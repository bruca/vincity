// @ts-check

import { createHash } from "node:crypto";
import { validateBytes } from "gltf-validator";
import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";
import { KARTAVIEW_SOURCE_POLICY } from "../acquisition/kartaViewImagery.mjs";
import { LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE } from "../build/texturedGlb.mjs";
import { resolveBuildingVisualConstraint } from "./developmentVisualPreview.mjs";
import {
  LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST,
  LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST_SHA256,
} from "./licensedBuildingCandidateWorker.mjs";
import { assertJsonSchema, loadJsonSchema } from "./jsonSchemaValidation.mjs";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const IDENTITY_PATTERN = /^[a-f0-9]{24}$/;
const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const JSON_CHUNK_TYPE = 0x4e4f534a;
const BIN_CHUNK_TYPE = 0x004e4942;
const MAX_CANDIDATE_BYTES = 2 * 1024 * 1024;
const MAX_CANDIDATE_TRIANGLES = 10_000;
const MAX_CANDIDATE_MATERIALS = 8;
const MAX_CANDIDATE_TEXTURES = 8;
const CURATOR_CATALOGUE_ARTIFACT_ID = "curator-visual-catalogue";
const CURATOR_PREVIEW_SCHEMA = loadJsonSchema(
  new URL("./schemas/curator-visual-preview.schema.json", import.meta.url),
);
const RAW_INFLUENCE_KEYS = Object.freeze([
  "kind",
  "observationId",
  "observationSha256",
  "sourceItemId",
  "capturedAt",
  "observedAt",
  "sourceImageSha256",
  "descriptorSha256",
  "sourceRegistryId",
  "providerId",
  "licenseId",
  "attribution",
  "inputMode",
  "sourcePixelsEmbedded",
  "exactFacadeReconstruction",
]);
const PRIVATE_METADATA_KEYS = new Set([
  "observationId",
  "observationSha256",
  "sourceItemId",
  "capturedAt",
  "observedAt",
  "sourceImageSha256",
  "descriptorSha256",
  "seed",
  "quarantineId",
  "jobId",
  "requestId",
]);
const RESTRICTED_METADATA_PATTERN =
  /https?:|google\s*(?:maps?|earth)|street[- ]?view|logo|trademark|trade[- ]?dress/i;

export const LICENSED_CURATOR_PREVIEW_NORMALIZATION = deepFreeze({
  id: "licensed-curator-preview-redaction",
  version: "1.0.0",
});

export const LICENSED_CURATOR_PREVIEW_LIMITS = deepFreeze({
  maxBytes: MAX_CANDIDATE_BYTES,
  maxTriangles: MAX_CANDIDATE_TRIANGLES,
  maxMaterials: MAX_CANDIDATE_MATERIALS,
  maxTextures: MAX_CANDIDATE_TEXTURES,
});

const CURATOR_GATES = deepFreeze({
  geometry: "pass",
  performance: "pass",
  fileSafety: "pass",
  privacy: "review",
  rights: "review",
  similarity: "review",
});
const PENDING_REVIEW = deepFreeze({
  status: "pending",
  reviewerId: null,
  reviewedAt: null,
  approvedSha256: null,
});
const NOT_PUBLISHED = deepFreeze({
  status: "not-published",
  worldReleaseId: null,
});
const ATTRIBUTION = deepFreeze({
  text: KARTAVIEW_SOURCE_POLICY.attribution,
  licenseId: KARTAVIEW_SOURCE_POLICY.licenseId,
});
const LIMITATIONS = deepFreeze([
  "Loopback curator inspection only; no human approval or publication is claimed.",
  "Privacy, rights, and visual similarity remain pending human review.",
  "Canonical footprint, height, collision, navigation, names, occupancy, and provenance remain unchanged.",
  "Private source identifiers and source-image evidence remain only in quarantine.",
]);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function exactObject(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_curator_preview_candidate", `${label} must be an object.`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(
      "invalid_curator_preview_candidate",
      `${label} must contain only its documented fields.`,
    );
  }
}

function parseGlb(bytesInput) {
  const bytes = Buffer.from(bytesInput || []);
  if (
    bytes.length < 28 ||
    bytes.length > MAX_CANDIDATE_BYTES ||
    bytes.readUInt32LE(0) !== GLB_MAGIC ||
    bytes.readUInt32LE(4) !== GLB_VERSION ||
    bytes.readUInt32LE(8) !== bytes.length
  ) {
    fail(
      "unsafe_curator_preview_glb",
      "The quarantined candidate must be one bounded, complete GLB 2 file.",
    );
  }
  const chunks = [];
  let offset = 12;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) {
      fail("unsafe_curator_preview_glb", "The GLB chunk table is truncated.");
    }
    const byteLength = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + byteLength;
    if (byteLength === 0 || byteLength % 4 !== 0 || end > bytes.length) {
      fail("unsafe_curator_preview_glb", "The GLB contains an invalid chunk.");
    }
    chunks.push({ type, bytes: Buffer.from(bytes.subarray(start, end)) });
    offset = end;
  }
  if (
    offset !== bytes.length ||
    chunks.length !== 2 ||
    chunks[0].type !== JSON_CHUNK_TYPE ||
    chunks[1].type !== BIN_CHUNK_TYPE
  ) {
    fail(
      "unsafe_curator_preview_glb",
      "Curator preview candidates require one JSON and one binary GLB chunk.",
    );
  }
  let document;
  try {
    document = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(chunks[0].bytes),
    );
  } catch (error) {
    fail(
      "unsafe_curator_preview_glb",
      "The GLB JSON chunk is not valid UTF-8 JSON.",
      { cause: error },
    );
  }
  return { bytes, document, binaryChunk: chunks[1].bytes };
}

function encodeGlb(document, binaryChunk) {
  const serialized = Buffer.from(JSON.stringify(document), "utf8");
  const jsonPadding = (4 - (serialized.length % 4)) % 4;
  const jsonChunk = Buffer.concat([
    serialized,
    Buffer.alloc(jsonPadding, 0x20),
  ]);
  const totalLength = 12 + 8 + jsonChunk.length + 8 + binaryChunk.length;
  const output = Buffer.alloc(totalLength);
  output.writeUInt32LE(GLB_MAGIC, 0);
  output.writeUInt32LE(GLB_VERSION, 4);
  output.writeUInt32LE(totalLength, 8);
  output.writeUInt32LE(jsonChunk.length, 12);
  output.writeUInt32LE(JSON_CHUNK_TYPE, 16);
  jsonChunk.copy(output, 20);
  const binaryHeader = 20 + jsonChunk.length;
  output.writeUInt32LE(binaryChunk.length, binaryHeader);
  output.writeUInt32LE(BIN_CHUNK_TYPE, binaryHeader + 4);
  binaryChunk.copy(output, binaryHeader + 8);
  return output;
}

function containsUri(value) {
  if (Array.isArray(value)) return value.some(containsUri);
  if (!value || typeof value !== "object") return false;
  if (Object.hasOwn(value, "uri")) return true;
  return Object.values(value).some(containsUri);
}

function containsPrivateMetadataKey(value) {
  if (Array.isArray(value)) return value.some(containsPrivateMetadataKey);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, child]) =>
      PRIVATE_METADATA_KEYS.has(key) || containsPrivateMetadataKey(child),
  );
}

function containsRestrictedMetadata(value) {
  if (Array.isArray(value)) return value.some(containsRestrictedMetadata);
  if (typeof value === "string") {
    // This exact reviewed recipe statement is a negative content-policy claim,
    // not embedded branded content.
    if (value === LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE.purpose) return false;
    return RESTRICTED_METADATA_PATTERN.test(value);
  }
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, child]) =>
      RESTRICTED_METADATA_PATTERN.test(key) ||
      containsRestrictedMetadata(child),
  );
}

function gltfStats(document) {
  let triangleCount = 0;
  let drawCallCount = 0;
  const positionAccessors = [];
  for (const mesh of document.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      const indexAccessor = document.accessors?.[primitive.indices];
      const positionAccessor =
        document.accessors?.[primitive.attributes?.POSITION];
      if (
        primitive.mode !== 4 ||
        !Number.isSafeInteger(indexAccessor?.count) ||
        indexAccessor.count <= 0 ||
        indexAccessor.count % 3 !== 0 ||
        positionAccessor?.type !== "VEC3" ||
        !Array.isArray(positionAccessor.min) ||
        !Array.isArray(positionAccessor.max) ||
        positionAccessor.min.length !== 3 ||
        positionAccessor.max.length !== 3 ||
        [...positionAccessor.min, ...positionAccessor.max].some(
          (coordinate) => !Number.isFinite(coordinate),
        )
      ) {
        fail(
          "unsafe_curator_preview_glb",
          "Curator preview geometry must use bounded indexed triangles.",
        );
      }
      triangleCount += indexAccessor.count / 3;
      drawCallCount += 1;
      positionAccessors.push(positionAccessor);
    }
  }
  if (positionAccessors.length === 0) {
    fail("unsafe_curator_preview_glb", "The GLB contains no visible geometry.");
  }
  const minimum = [0, 1, 2].map((axis) =>
    Math.min(...positionAccessors.map(({ min }) => min[axis])),
  );
  const maximum = [0, 1, 2].map((axis) =>
    Math.max(...positionAccessors.map(({ max }) => max[axis])),
  );
  if (minimum.some((value, index) => value > maximum[index])) {
    fail("unsafe_curator_preview_glb", "The GLB position bounds are invalid.");
  }
  return {
    minimum,
    maximum,
    observed: {
      triangleCount,
      drawCallCount,
      materialCount: document.materials?.length || 0,
      textureCount: document.textures?.length || 0,
      imageCount: document.images?.length || 0,
      animationCount: document.animations?.length || 0,
      skinCount: document.skins?.length || 0,
      cameraCount: document.cameras?.length || 0,
    },
  };
}

function boundsFromStats(anchor, stats) {
  return {
    crs: "EPSG:32649",
    minEastingM: anchor.eastingM + stats.minimum[0],
    minNorthingM: anchor.northingM - stats.maximum[2],
    minElevationM: anchor.elevationM + stats.minimum[1],
    maxEastingM: anchor.eastingM + stats.maximum[0],
    maxNorthingM: anchor.northingM - stats.minimum[2],
    maxElevationM: anchor.elevationM + stats.maximum[1],
  };
}

function boundsFit(inner, outer, toleranceM = 1e-5) {
  return (
    inner.minEastingM >= outer.minEastingM - toleranceM &&
    inner.maxEastingM <= outer.maxEastingM + toleranceM &&
    inner.minNorthingM >= outer.minNorthingM - toleranceM &&
    inner.maxNorthingM <= outer.maxNorthingM + toleranceM &&
    inner.minElevationM >= outer.minElevationM - toleranceM &&
    inner.maxElevationM <= outer.maxElevationM + toleranceM
  );
}

function statsPassBudgets(stats) {
  return (
    stats.triangleCount > 0 &&
    stats.triangleCount <= MAX_CANDIDATE_TRIANGLES &&
    stats.materialCount <= MAX_CANDIDATE_MATERIALS &&
    stats.textureCount <= MAX_CANDIDATE_TEXTURES &&
    stats.imageCount <= MAX_CANDIDATE_TEXTURES &&
    stats.animationCount === 0 &&
    stats.skinCount === 0 &&
    stats.cameraCount === 0
  );
}

function sourceRecord(influence) {
  return {
    sourceRegistryId: influence.sourceRegistryId,
    providerId: influence.providerId,
    itemId: influence.sourceItemId,
    capturedAt: influence.capturedAt,
    observedAt: influence.observedAt,
    licenseId: influence.licenseId,
    licenseUrl: KARTAVIEW_SOURCE_POLICY.licenseUrl,
    attribution: influence.attribution,
    termsUrl: KARTAVIEW_SOURCE_POLICY.termsUrl,
  };
}

function expectedRights(identity, influence, canonicalConstraintSha256) {
  return [
    {
      inputId: "canonical-building-constraint-v1",
      sha256: canonicalConstraintSha256,
      rightsBasis: "licensed",
      licenseId: "ODbL-1.0",
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
    {
      inputId: `licensed-image-${identity}`,
      sha256: influence.sourceImageSha256,
      rightsBasis: "licensed",
      licenseId: KARTAVIEW_SOURCE_POLICY.licenseId,
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
    {
      inputId: `visual-cues-${identity}`,
      sha256: influence.descriptorSha256,
      rightsBasis: "licensed",
      licenseId: KARTAVIEW_SOURCE_POLICY.licenseId,
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
    {
      inputId: `imagery-source-${identity}`,
      sha256: sha256(Buffer.from(stableJson(sourceRecord(influence)), "utf8")),
      rightsBasis: "licensed",
      licenseId: KARTAVIEW_SOURCE_POLICY.licenseId,
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
    {
      inputId: "licensed-building-visual-recipe-v1",
      sha256:
        LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.supplyChain.codeRevision.slice(
          "sha256:".length,
        ),
      rightsBasis: "owned",
      licenseId: "MIT",
      rightsReviewed: true,
      generatorUseAllowed: true,
    },
  ];
}

function validatePinnedRecord(record, rawBytes, influence, constraint) {
  exactObject(
    record,
    [
      "schemaVersion",
      "jobId",
      "candidateId",
      "requestId",
      "artifact",
      "provenance",
    ],
    "Quarantine record",
  );
  exactObject(
    record.artifact,
    ["artifactKind", "mediaType", "sha256", "bytes"],
    "Quarantine artifact",
  );
  exactObject(
    record.provenance,
    [
      "providerManifestSha256",
      "providerManifest",
      "generator",
      "promptOrRecipeSha256",
      "inputRights",
      "seed",
    ],
    "Quarantine provenance",
  );
  const identity = record.candidateId?.replace(
    /^licensed-building-candidate-/,
    "",
  );
  const recipeSha256 =
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.supplyChain.codeRevision.slice(
      "sha256:".length,
    );
  const expectedIdentity = sha256(
    `${influence.observationId}:${constraint.feature.id}:${influence.descriptorSha256}`,
  ).slice(0, 24);
  if (
    record.schemaVersion !== 1 ||
    !IDENTITY_PATTERN.test(identity || "") ||
    identity !== expectedIdentity ||
    record.jobId !== `licensed-building-job-${identity}` ||
    record.requestId !== `generic-building-visual-${identity}` ||
    record.artifact.artifactKind !== "licensed-building-visual-glb" ||
    record.artifact.mediaType !== "model/gltf-binary" ||
    record.artifact.bytes !== rawBytes.length ||
    record.artifact.sha256 !== sha256(rawBytes) ||
    record.provenance.providerManifestSha256 !==
      LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST_SHA256 ||
    stableJson(record.provenance.providerManifest) !==
      stableJson(LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST) ||
    stableJson(record.provenance.generator) !==
      stableJson({
        kind: "procedural",
        providerId: "vincity-licensed-building-visual",
        modelId: null,
        version: LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE.version,
      }) ||
    record.provenance.promptOrRecipeSha256 !== recipeSha256 ||
    record.provenance.seed !==
      `nha-trang-kartaview-v1-${influence.sourceItemId}` ||
    stableJson(record.provenance.inputRights) !==
      stableJson(
        expectedRights(
          identity,
          influence,
          constraint.canonicalConstraintSha256,
        ),
      )
  ) {
    fail(
      "curator_preview_record_binding_failed",
      "The quarantine record does not match the pinned licensed-building provider and canonical target.",
    );
  }
}

function validateRawDocument(document, constraint) {
  const extras = document?.extras;
  exactObject(
    extras,
    [
      "coordinateSystem",
      "sourceCrs",
      "gameplayCrs",
      "origin",
      "artRecipe",
      "artTruthBoundary",
      "featureBinding",
      "visualInfluence",
    ],
    "Quarantined GLB extras",
  );
  exactObject(
    extras.featureBinding,
    ["featureId", "presentation", "canonicalGeographyMutation"],
    "Quarantined GLB feature binding",
  );
  exactObject(
    extras.visualInfluence,
    RAW_INFLUENCE_KEYS,
    "Quarantined GLB visual influence",
  );
  const influence = extras.visualInfluence;
  const captured = Date.parse(influence.capturedAt);
  const observed = Date.parse(influence.observedAt);
  if (
    document.asset?.version !== "2.0" ||
    document.scene !== 0 ||
    containsUri(document) ||
    containsRestrictedMetadata(document) ||
    (document.extensionsRequired?.length || 0) !== 0 ||
    extras.coordinateSystem !==
      "feature-anchor-local right-handed metres; X=east, Y=up, -Z=north" ||
    extras.sourceCrs !== "EPSG:4326" ||
    extras.gameplayCrs !== "EPSG:32649" ||
    stableJson(extras.origin) !== stableJson(constraint.anchor) ||
    stableJson(extras.artRecipe) !==
      stableJson(LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE) ||
    extras.artTruthBoundary !==
      "Generic visual augmentation only; canonical footprint, height, collision, names, occupancy, and provenance remain unchanged." ||
    extras.featureBinding.featureId !== constraint.feature.id ||
    extras.featureBinding.presentation !== "overlay-canonical-mock" ||
    extras.featureBinding.canonicalGeographyMutation !== false ||
    influence.kind !== "licensed-street-imagery-descriptor" ||
    influence.observationId !==
      `kartaview-observation-${influence.sourceItemId}` ||
    !/^\d{1,20}$/.test(influence.sourceItemId || "") ||
    !SHA256_PATTERN.test(influence.observationSha256 || "") ||
    !SHA256_PATTERN.test(influence.sourceImageSha256 || "") ||
    !SHA256_PATTERN.test(influence.descriptorSha256 || "") ||
    !Number.isFinite(captured) ||
    !Number.isFinite(observed) ||
    captured > observed ||
    influence.sourceRegistryId !== KARTAVIEW_SOURCE_POLICY.sourceRegistryId ||
    influence.providerId !== KARTAVIEW_SOURCE_POLICY.providerId ||
    influence.licenseId !== KARTAVIEW_SOURCE_POLICY.licenseId ||
    influence.attribution !== KARTAVIEW_SOURCE_POLICY.attribution ||
    influence.inputMode !== "muted-palette-and-coarse-rhythm-only" ||
    influence.sourcePixelsEmbedded !== false ||
    influence.exactFacadeReconstruction !== false
  ) {
    fail(
      "curator_preview_glb_binding_failed",
      "The quarantined GLB is not bound to its canonical, non-reconstructive licensed inputs.",
    );
  }
  return influence;
}

function normalizedDocument(rawDocument) {
  const document = structuredClone(rawDocument);
  document.extras.visualInfluence = {
    kind: "licensed-street-imagery-derived-generic-cues",
    sourceRegistryId: KARTAVIEW_SOURCE_POLICY.sourceRegistryId,
    providerId: KARTAVIEW_SOURCE_POLICY.providerId,
    licenseId: KARTAVIEW_SOURCE_POLICY.licenseId,
    attribution: KARTAVIEW_SOURCE_POLICY.attribution,
    inputMode: "muted-palette-and-coarse-rhythm-only",
    sourcePixelsEmbedded: false,
    exactFacadeReconstruction: false,
    privateSourceMetadataEmbedded: false,
  };
  document.extras.curatorPreview = {
    developmentOnly: true,
    inspectionOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    normalization: LICENSED_CURATOR_PREVIEW_NORMALIZATION,
  };
  return document;
}

function assertNormalizedPrivacy(document, rawRecord, rawInfluence) {
  if (
    containsUri(document) ||
    containsPrivateMetadataKey(document) ||
    containsRestrictedMetadata(document)
  ) {
    fail(
      "curator_preview_redaction_failed",
      "The normalized preview still contains private metadata or external resources.",
    );
  }
  const serialized = JSON.stringify(document);
  const privateValues = [
    rawRecord.jobId,
    rawRecord.candidateId,
    rawRecord.requestId,
    rawRecord.artifact.sha256,
    rawRecord.provenance.seed,
    rawInfluence.observationId,
    rawInfluence.observationSha256,
    rawInfluence.sourceItemId,
    rawInfluence.capturedAt,
    rawInfluence.observedAt,
    rawInfluence.sourceImageSha256,
    rawInfluence.descriptorSha256,
  ];
  if (
    privateValues.some(
      (value) => typeof value === "string" && serialized.includes(value),
    ) ||
    /https?:\/\//i.test(serialized) ||
    /foundry-[a-f0-9]{64}/i.test(serialized)
  ) {
    fail(
      "curator_preview_redaction_failed",
      "The normalized preview retained a private source value.",
    );
  }
}

function descriptor(id, mediaType, extension, bytes) {
  const digest = sha256(bytes);
  return {
    id,
    mediaType,
    digest: `sha256:${digest}`,
    bytes: bytes.length,
    url: `objects/${digest}.${extension}`,
  };
}

function asset(descriptorValue, extension, bytes) {
  return {
    path: descriptorValue.url,
    bytes: Buffer.from(bytes),
    mediaType: descriptorValue.mediaType,
    extension,
  };
}

/**
 * Rebind, revalidate, redact, and stage one quarantine candidate entirely in
 * memory. The returned closure contains no quarantine ID, raw candidate bytes,
 * source item ID, source image digest, observation digest, timestamp, or seed.
 */
export async function stageLicensedCuratorVisualPreview({
  worldPack,
  quarantineCandidate,
}) {
  if (
    worldPack?.manifest?.releaseId !== "nha-trang-core-v2" ||
    worldPack.manifest.packId !== "nha-trang-downtown-northwest-preview" ||
    worldPack.manifest.status !== "preview" ||
    worldPack.manifest.curatorVisualPreview ||
    !quarantineCandidate?.record ||
    !Buffer.isBuffer(quarantineCandidate.artifactBytes)
  ) {
    fail(
      "invalid_curator_preview_stage",
      "Curator preview staging requires the clean checked v2 preview and one verified quarantine candidate.",
    );
  }
  const raw = parseGlb(quarantineCandidate.artifactBytes);
  const featureId = raw.document?.extras?.featureBinding?.featureId;
  const constraint = resolveBuildingVisualConstraint(worldPack, featureId);
  const influence = validateRawDocument(raw.document, constraint);
  validatePinnedRecord(
    quarantineCandidate.record,
    raw.bytes,
    influence,
    constraint,
  );
  const rawStats = gltfStats(raw.document);
  const artifactBounds = boundsFromStats(constraint.anchor, rawStats);
  if (
    !boundsFit(artifactBounds, constraint.envelope) ||
    !statsPassBudgets(rawStats.observed)
  ) {
    fail(
      "curator_preview_technical_gate_failed",
      "The quarantined candidate exceeds its canonical envelope or technical budget.",
    );
  }

  const normalizedJson = normalizedDocument(raw.document);
  assertNormalizedPrivacy(
    normalizedJson,
    quarantineCandidate.record,
    influence,
  );
  const normalizedBytes = encodeGlb(normalizedJson, raw.binaryChunk);
  if (normalizedBytes.length > MAX_CANDIDATE_BYTES) {
    fail(
      "curator_preview_technical_gate_failed",
      "The normalized candidate exceeds its byte budget.",
    );
  }
  const normalized = parseGlb(normalizedBytes);
  assertNormalizedPrivacy(
    normalized.document,
    quarantineCandidate.record,
    influence,
  );
  const normalizedStats = gltfStats(normalized.document);
  const normalizedBounds = boundsFromStats(constraint.anchor, normalizedStats);
  if (
    stableJson(normalizedBounds) !== stableJson(artifactBounds) ||
    !raw.binaryChunk.equals(normalized.binaryChunk) ||
    !boundsFit(normalizedBounds, constraint.envelope) ||
    !statsPassBudgets(normalizedStats.observed)
  ) {
    fail(
      "curator_preview_normalization_changed_geometry",
      "Metadata normalization must not change candidate geometry or binary resources.",
    );
  }
  const [rawValidation, normalizedValidation] = await Promise.all([
    validateBytes(new Uint8Array(raw.bytes), {
      uri: "private-candidate.glb",
      maxIssues: 100,
    }),
    validateBytes(new Uint8Array(normalized.bytes), {
      uri: "curator-preview.glb",
      maxIssues: 100,
    }),
  ]);
  for (const validation of [rawValidation, normalizedValidation]) {
    if (
      validation.issues.numErrors !== 0 ||
      validation.issues.numWarnings !== 0
    ) {
      fail(
        "curator_preview_gltf_validation_failed",
        "The candidate failed clean Khronos glTF validation.",
      );
    }
  }

  const artifactSha256 = sha256(normalized.bytes);
  const shortHash = artifactSha256.slice(0, 12);
  const candidateId = `curator-preview-${featureId}-${shortHash}`;
  const artifactPrefix = `curator-preview-${featureId}`;
  const modelDescriptor = descriptor(
    `${artifactPrefix}-model`,
    "model/gltf-binary",
    "glb",
    normalized.bytes,
  );
  const inspection = {
    schemaVersion: 1,
    worldReleaseId: worldPack.manifest.releaseId,
    packId: worldPack.manifest.packId,
    featureId,
    candidateId,
    artifactSha256,
    normalization: LICENSED_CURATOR_PREVIEW_NORMALIZATION,
    validator: {
      id: "KhronosGroup glTF-Validator",
      version: normalizedValidation.validatorVersion,
      errors: normalizedValidation.issues.numErrors,
      warnings: normalizedValidation.issues.numWarnings,
      infos: normalizedValidation.issues.numInfos,
    },
    limits: LICENSED_CURATOR_PREVIEW_LIMITS,
    observed: {
      bytes: normalized.bytes.length,
      ...normalizedStats.observed,
    },
    gates: CURATOR_GATES,
    evidence: {
      coordinateFrame: "feature-anchor-local EPSG:32649",
      envelopeFit: "pass",
      externalResources: 0,
      sourcePixelsEmbedded: false,
      exactFacadeReconstruction: false,
      privateSourceMetadataEmbedded: false,
      canonicalGeographyMutation: false,
    },
    review: PENDING_REVIEW,
    publication: NOT_PUBLISHED,
    limitations: LIMITATIONS,
    attribution: ATTRIBUTION,
  };
  assertJsonSchema(CURATOR_PREVIEW_SCHEMA, inspection, {
    code: "invalid_curator_preview_inspection",
    label: "Curator visual inspection",
  });
  const inspectionBytes = jsonBytes(inspection);
  const inspectionDescriptor = descriptor(
    `${artifactPrefix}-inspection`,
    "application/json",
    "curator-inspection.json",
    inspectionBytes,
  );
  const entry = {
    visualId: `curator-visual-${featureId}-${shortHash}`,
    featureId,
    kind: "building-exterior",
    presentation: "overlay-canonical-mock",
    artifactId: modelDescriptor.id,
    inspectionArtifactId: inspectionDescriptor.id,
    anchor: constraint.anchor,
    bounds: normalizedBounds,
    candidate: {
      candidateId,
      sha256: artifactSha256,
      status: "inspection-only",
    },
    gates: CURATOR_GATES,
    review: PENDING_REVIEW,
    publication: NOT_PUBLISHED,
    labels: {
      vi: "Bản xem trước dành cho giám tuyển — chưa được duyệt",
      en: "Curator preview — not approved",
    },
    attribution: ATTRIBUTION,
  };
  const catalogue = {
    schemaVersion: 1,
    worldReleaseId: worldPack.manifest.releaseId,
    packId: worldPack.manifest.packId,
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
  assertJsonSchema(CURATOR_PREVIEW_SCHEMA, catalogue, {
    code: "invalid_curator_preview_catalogue",
    label: "Curator visual catalogue",
  });
  const catalogueBytes = jsonBytes(catalogue);
  const catalogueDescriptor = descriptor(
    CURATOR_CATALOGUE_ARTIFACT_ID,
    "application/json",
    "curator-catalogue.json",
    catalogueBytes,
  );
  const curatorVisualPreview = {
    schemaVersion: 1,
    developmentOnly: true,
    inspectionOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    catalogueArtifactId: CURATOR_CATALOGUE_ARTIFACT_ID,
  };
  assertJsonSchema(CURATOR_PREVIEW_SCHEMA, curatorVisualPreview, {
    code: "invalid_curator_preview_manifest_extension",
    label: "Curator visual manifest extension",
  });
  const result = {
    manifest: deepFreeze({
      ...worldPack.manifest,
      artifacts: [
        ...worldPack.manifest.artifacts,
        modelDescriptor,
        inspectionDescriptor,
        catalogueDescriptor,
      ],
      curatorVisualPreview,
    }),
    assets: [
      ...worldPack.assets,
      asset(modelDescriptor, "glb", normalized.bytes),
      asset(inspectionDescriptor, "curator-inspection.json", inspectionBytes),
      asset(catalogueDescriptor, "curator-catalogue.json", catalogueBytes),
    ],
    summary: deepFreeze({
      worldReleaseId: worldPack.manifest.releaseId,
      packId: worldPack.manifest.packId,
      featureId,
      candidateId,
      artifactSha256,
      reviewStatus: "pending",
      publicationStatus: "not-published",
    }),
  };
  const publicPreviewBytes = [
    normalized.bytes,
    inspectionBytes,
    catalogueBytes,
  ];
  const forbiddenValues = [
    quarantineCandidate.quarantineId,
    quarantineCandidate.record.jobId,
    quarantineCandidate.record.candidateId,
    quarantineCandidate.record.requestId,
    quarantineCandidate.record.artifact.sha256,
    quarantineCandidate.record.provenance.seed,
    influence.observationId,
    influence.observationSha256,
    influence.sourceItemId,
    influence.capturedAt,
    influence.observedAt,
    influence.sourceImageSha256,
    influence.descriptorSha256,
  ].filter((value) => typeof value === "string" && value.length > 0);
  if (
    publicPreviewBytes.some((bytes) => {
      const serialized = bytes.toString("latin1");
      return forbiddenValues.some((value) => serialized.includes(value));
    })
  ) {
    fail(
      "curator_preview_redaction_failed",
      "A staged curator artifact contains private quarantine metadata.",
    );
  }
  return Object.freeze(result);
}

export const LICENSED_CURATOR_PREVIEW = deepFreeze({
  catalogueArtifactId: CURATOR_CATALOGUE_ARTIFACT_ID,
  gates: CURATOR_GATES,
  attribution: ATTRIBUTION,
});
