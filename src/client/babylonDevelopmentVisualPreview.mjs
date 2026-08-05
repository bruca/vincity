import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import "@babylonjs/loaders/glTF/index.js";
import { frozenJson } from "../engine/contracts.mjs";
import {
  defineAssetCandidate,
  defineAssetGenerationRequest,
} from "../world/generation/assetCandidate.mjs";

const CATALOGUE_ARTIFACT_ID = "development-visual-catalogue";
const CATALOGUE_MEDIA_TYPE = "application/json";
const GLB_MEDIA_TYPE = "model/gltf-binary";
const LOCAL_AXES = "X=east, Y=up, -Z=north";
const SIMULATION_CRS = "EPSG:32649";
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SHA256_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/;
const MAX_CATALOGUE_BYTES = 256 * 1024;
const MAX_DEVELOPMENT_GLB_BYTES = 2 * 1024 * 1024;
const MAX_CATALOGUE_ENTRIES = 128;
const ENVELOPE_TOLERANCE_M = 0.05;

function fail(message) {
  throw new Error(message);
}

function exactObject(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(`${label} has an unsupported shape.`);
  }
  return value;
}

function boundedIdentifier(value, label) {
  if (typeof value !== "string" || !IDENTIFIER_PATTERN.test(value)) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function boundedText(value, label, { allowNull = false } = {}) {
  if (allowNull && value === null) return value;
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 160 ||
    value !== value.trim() ||
    value !== value.normalize("NFC")
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function developmentVisualDeclaration(manifest) {
  exactObject(
    manifest?.developmentVisualPreview,
    [
      "schemaVersion",
      "developmentOnly",
      "catalogueArtifactId",
      "reviewStatus",
      "publicationStatus",
    ],
    "The development-visual declaration",
  );
  if (
    manifest.status !== "preview" ||
    manifest.developmentVisualPreview.schemaVersion !== 1 ||
    manifest.developmentVisualPreview.developmentOnly !== true ||
    manifest.developmentVisualPreview.catalogueArtifactId !==
      CATALOGUE_ARTIFACT_ID ||
    manifest.developmentVisualPreview.reviewStatus !== "pending" ||
    manifest.developmentVisualPreview.publicationStatus !== "not-published"
  ) {
    fail("The development-visual declaration is unsupported.");
  }
  boundedIdentifier(manifest.releaseId, "The active world release ID");
  return manifest.developmentVisualPreview;
}

function artifactFromManifest(
  manifest,
  artifactId,
  mediaType,
  maximumBytes,
  urlSuffix,
) {
  developmentVisualDeclaration(manifest);
  boundedIdentifier(artifactId, "The development artifact ID");
  if (!Array.isArray(manifest.artifacts)) {
    fail("The world release artifact catalogue is invalid.");
  }
  const matches = manifest.artifacts.filter(
    (candidate) => candidate?.id === artifactId,
  );
  if (matches.length !== 1) {
    fail(`The world release must declare exactly one ${artifactId} artifact.`);
  }
  const artifact = matches[0];
  exactObject(
    artifact,
    ["id", "mediaType", "digest", "bytes", "url"],
    `The ${artifactId} artifact`,
  );
  if (
    artifact.mediaType !== mediaType ||
    !Number.isSafeInteger(artifact.bytes) ||
    artifact.bytes < 1 ||
    artifact.bytes > maximumBytes ||
    !SHA256_DIGEST_PATTERN.test(artifact.digest) ||
    typeof artifact.url !== "string" ||
    artifact.url.length === 0 ||
    artifact.url.length > 512 ||
    !artifact.url.endsWith(urlSuffix) ||
    !artifact.url.includes(artifact.digest.slice("sha256:".length))
  ) {
    fail(`The ${artifactId} artifact descriptor is invalid.`);
  }
  return artifact;
}

function artifactUrl(manifestUrl, artifact, baseUrl) {
  let manifestAddress;
  let artifactAddress;
  try {
    manifestAddress = new URL(manifestUrl, baseUrl);
    artifactAddress = new URL(artifact.url, manifestAddress);
  } catch {
    fail(`The ${artifact.id} artifact URL is invalid.`);
  }
  if (
    !["http:", "https:"].includes(artifactAddress.protocol) ||
    artifactAddress.origin !== manifestAddress.origin
  ) {
    fail(`The ${artifact.id} artifact must use a same-origin HTTP URL.`);
  }
  return artifactAddress.href;
}

async function sha256(bytes, cryptoImpl) {
  const digest = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function fetchVerifiedReleaseArtifact({
  manifest,
  manifestUrl,
  artifactId,
  mediaType,
  maximumBytes,
  fetchImpl,
  cryptoImpl,
  baseUrl,
  urlSuffix,
}) {
  const artifact = artifactFromManifest(
    manifest,
    artifactId,
    mediaType,
    maximumBytes,
    urlSuffix,
  );
  if (
    typeof manifestUrl !== "string" ||
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function" ||
    typeof baseUrl !== "string"
  ) {
    fail("Verified development-visual loading is unavailable.");
  }
  const response = await fetchImpl(
    artifactUrl(manifestUrl, artifact, baseUrl),
    { cache: "force-cache" },
  );
  if (!response?.ok || typeof response.arrayBuffer !== "function") {
    fail(`${artifact.id} returned ${response?.status || 0}.`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== artifact.bytes) {
    fail(`${artifact.id} failed its byte-size check.`);
  }
  const actualDigest = await sha256(bytes, cryptoImpl);
  if (artifact.digest !== `sha256:${actualDigest}`) {
    fail(`${artifact.id} failed its SHA-256 check.`);
  }
  return bytes;
}

function finiteAnchor(value, label) {
  exactObject(value, ["crs", "eastingM", "northingM", "elevationM"], label);
  if (
    value.crs !== SIMULATION_CRS ||
    !Number.isFinite(value.eastingM) ||
    !Number.isFinite(value.northingM) ||
    !Number.isFinite(value.elevationM)
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function finiteBounds(value, label) {
  exactObject(
    value,
    [
      "crs",
      "minEastingM",
      "minNorthingM",
      "minElevationM",
      "maxEastingM",
      "maxNorthingM",
      "maxElevationM",
    ],
    label,
  );
  if (
    value.crs !== SIMULATION_CRS ||
    ![
      value.minEastingM,
      value.minNorthingM,
      value.minElevationM,
      value.maxEastingM,
      value.maxNorthingM,
      value.maxElevationM,
    ].every(Number.isFinite) ||
    value.maxEastingM <= value.minEastingM ||
    value.maxNorthingM <= value.minNorthingM ||
    value.maxElevationM <= value.minElevationM
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function semanticFeatureEnvelope(feature, origin) {
  if (
    feature?.kind !== "building" ||
    !Array.isArray(feature.localGeometry) ||
    feature.localGeometry.length < 4 ||
    !feature.localGeometry.every(
      (point) =>
        Number.isFinite(point?.x) &&
        Number.isFinite(point?.y) &&
        Number.isFinite(point?.z),
    ) ||
    !Number.isFinite(feature.properties?.heightM) ||
    feature.properties.heightM <= 0
  ) {
    fail(
      `Development visual target ${feature?.id || "unknown"} is not a valid building.`,
    );
  }
  const eastings = feature.localGeometry.map(
    (point) => origin.eastingM + point.x,
  );
  const northings = feature.localGeometry.map(
    (point) => origin.northingM - point.z,
  );
  const elevations = feature.localGeometry.map((point) => point.y);
  const minimumElevation = Math.min(...elevations);
  return {
    minEastingM: Math.min(...eastings),
    minNorthingM: Math.min(...northings),
    minElevationM: minimumElevation,
    maxEastingM: Math.max(...eastings),
    maxNorthingM: Math.max(...northings),
    maxElevationM: minimumElevation + feature.properties.heightM,
  };
}

function inside(value, minimum, maximum) {
  return (
    value >= minimum - ENVELOPE_TOLERANCE_M &&
    value <= maximum + ENVELOPE_TOLERANCE_M
  );
}

function validateEnvelopeFit(entry, feature, origin) {
  const canonical = semanticFeatureEnvelope(feature, origin);
  const bounds = entry.bounds;
  if (
    !inside(bounds.minEastingM, canonical.minEastingM, canonical.maxEastingM) ||
    !inside(bounds.maxEastingM, canonical.minEastingM, canonical.maxEastingM) ||
    !inside(
      bounds.minNorthingM,
      canonical.minNorthingM,
      canonical.maxNorthingM,
    ) ||
    !inside(
      bounds.maxNorthingM,
      canonical.minNorthingM,
      canonical.maxNorthingM,
    ) ||
    !inside(
      bounds.minElevationM,
      canonical.minElevationM,
      canonical.maxElevationM,
    ) ||
    !inside(
      bounds.maxElevationM,
      canonical.minElevationM,
      canonical.maxElevationM,
    )
  ) {
    fail(
      `Development visual ${entry.visualId} exceeds its canonical building envelope.`,
    );
  }
  if (
    !inside(entry.anchor.eastingM, bounds.minEastingM, bounds.maxEastingM) ||
    !inside(entry.anchor.northingM, bounds.minNorthingM, bounds.maxNorthingM) ||
    !inside(entry.anchor.elevationM, bounds.minElevationM, bounds.maxElevationM)
  ) {
    fail(
      `Development visual ${entry.visualId} has an anchor outside its bounds.`,
    );
  }
}

function validateCatalogueEntry(entry, manifest, semanticFeatures, origin) {
  exactObject(
    entry,
    [
      "visualId",
      "featureId",
      "kind",
      "presentation",
      "artifactId",
      "validationArtifactId",
      "provenanceArtifactId",
      "anchor",
      "bounds",
      "candidate",
      "technicalValidation",
      "review",
      "publication",
      "labels",
    ],
    "A development-visual catalogue entry",
  );
  boundedIdentifier(entry.visualId, "The development visual ID");
  boundedIdentifier(entry.featureId, "The development visual feature ID");
  if (
    entry.kind !== "building-exterior" ||
    entry.presentation !== "overlay-canonical-mock"
  ) {
    fail(
      `Development visual ${entry.visualId} has an unsupported presentation.`,
    );
  }
  const releaseArtifact = artifactFromManifest(
    manifest,
    entry.artifactId,
    GLB_MEDIA_TYPE,
    MAX_DEVELOPMENT_GLB_BYTES,
    ".glb",
  );
  const validationArtifact = artifactFromManifest(
    manifest,
    entry.validationArtifactId,
    CATALOGUE_MEDIA_TYPE,
    MAX_CATALOGUE_BYTES,
    ".visual-validation.json",
  );
  const provenanceArtifact = artifactFromManifest(
    manifest,
    entry.provenanceArtifactId,
    CATALOGUE_MEDIA_TYPE,
    MAX_CATALOGUE_BYTES,
    ".visual-provenance.json",
  );
  if (
    new Set([
      CATALOGUE_ARTIFACT_ID,
      releaseArtifact.id,
      validationArtifact.id,
      provenanceArtifact.id,
    ]).size !== 4
  ) {
    fail(
      `Development visual ${entry.visualId} must use distinct release artifacts.`,
    );
  }
  finiteAnchor(entry.anchor, `Development visual ${entry.visualId} anchor`);
  finiteBounds(entry.bounds, `Development visual ${entry.visualId} bounds`);
  exactObject(
    entry.candidate,
    ["candidateId", "sha256", "status"],
    `Development visual ${entry.visualId} candidate`,
  );
  boundedIdentifier(entry.candidate.candidateId, "The candidate ID");
  if (
    !SHA256_PATTERN.test(entry.candidate.sha256) ||
    entry.candidate.status !== "technical-validation-passed"
  ) {
    fail(
      `Development visual ${entry.visualId} has invalid candidate metadata.`,
    );
  }
  exactObject(
    entry.technicalValidation,
    ["status", "sha256"],
    `Development visual ${entry.visualId} technical validation`,
  );
  if (
    entry.technicalValidation.status !== "pass" ||
    !SHA256_PATTERN.test(entry.technicalValidation.sha256) ||
    entry.technicalValidation.sha256 !==
      validationArtifact.digest.slice("sha256:".length)
  ) {
    fail(
      `Development visual ${entry.visualId} has unsupported technical gate results.`,
    );
  }
  exactObject(
    entry.review,
    ["status", "reviewerId", "reviewedAt", "approvedSha256"],
    `Development visual ${entry.visualId} review`,
  );
  if (
    entry.review.status !== "pending" ||
    entry.review.reviewerId !== null ||
    entry.review.reviewedAt !== null ||
    entry.review.approvedSha256 !== null
  ) {
    fail(
      `Development visual ${entry.visualId} must remain pending human review.`,
    );
  }
  exactObject(
    entry.publication,
    ["status", "worldReleaseId"],
    `Development visual ${entry.visualId} publication`,
  );
  if (
    entry.publication.status !== "not-published" ||
    entry.publication.worldReleaseId !== null
  ) {
    fail(`Development visual ${entry.visualId} must remain unpublished.`);
  }
  const artifactHash = releaseArtifact.digest.slice("sha256:".length);
  if (entry.candidate.sha256 !== artifactHash) {
    fail(
      `Development visual ${entry.visualId} candidate hash does not match its exact bytes.`,
    );
  }
  exactObject(
    entry.labels,
    ["vi", "en"],
    `Development visual ${entry.visualId} label`,
  );
  boundedText(entry.labels.vi, "The Vietnamese development visual label");
  boundedText(entry.labels.en, "The English development visual label");
  if (
    entry.labels.vi !== "Bản xem trước kỹ thuật — chưa được duyệt" ||
    entry.labels.en !== "Technical preview — not approved"
  ) {
    fail(`Development visual ${entry.visualId} has unsupported labels.`);
  }
  const feature = semanticFeatures.get(entry.featureId);
  if (!feature) {
    fail(`Development visual ${entry.visualId} targets an unknown feature.`);
  }
  validateEnvelopeFit(entry, feature, origin);
  return entry;
}

/**
 * Validates an immutable development-visual catalogue against the active preview
 * and its canonical semantic building envelopes. This is a defensive AABB
 * check; the release builder remains responsible for exact polygon-fit gates.
 */
export function validateDevelopmentVisualCatalogue({
  manifest,
  catalogue,
  semantic,
}) {
  developmentVisualDeclaration(manifest);
  exactObject(
    catalogue,
    [
      "schemaVersion",
      "worldReleaseId",
      "developmentOnly",
      "reviewStatus",
      "publicationStatus",
      "coordinateSystem",
      "entries",
    ],
    "The development-visual catalogue",
  );
  if (
    catalogue.schemaVersion !== 1 ||
    catalogue.worldReleaseId !== manifest.releaseId ||
    catalogue.developmentOnly !== true ||
    catalogue.reviewStatus !== "pending" ||
    catalogue.publicationStatus !== "not-published"
  ) {
    fail("The development-visual catalogue does not match the active preview.");
  }
  exactObject(
    catalogue.coordinateSystem,
    ["crs", "localAxes"],
    "The development-visual coordinate system",
  );
  if (
    catalogue.coordinateSystem.crs !== SIMULATION_CRS ||
    catalogue.coordinateSystem.localAxes !== LOCAL_AXES
  ) {
    fail("The development-visual coordinate system is unsupported.");
  }
  if (
    semantic?.releaseId !== manifest.releaseId ||
    semantic?.coordinateSystem?.gameplayCrs !== SIMULATION_CRS ||
    semantic?.coordinateSystem?.localAxes !== LOCAL_AXES ||
    semantic?.coordinateSystem?.origin?.crs !== SIMULATION_CRS ||
    !Number.isFinite(semantic.coordinateSystem.origin.eastingM) ||
    !Number.isFinite(semantic.coordinateSystem.origin.northingM) ||
    !Array.isArray(semantic.features)
  ) {
    fail("The semantic scene cannot authorize development visual targets.");
  }
  const semanticFeatures = new Map();
  for (const feature of semantic.features) {
    if (typeof feature?.id !== "string" || semanticFeatures.has(feature.id)) {
      fail("The semantic scene has invalid or duplicate feature IDs.");
    }
    semanticFeatures.set(feature.id, feature);
  }
  if (
    !Array.isArray(catalogue.entries) ||
    catalogue.entries.length > MAX_CATALOGUE_ENTRIES
  ) {
    fail(
      "The development-visual catalogue entry list is invalid or too large.",
    );
  }
  const visualIds = new Set();
  const targetIds = new Set();
  for (const entry of catalogue.entries) {
    validateCatalogueEntry(
      entry,
      manifest,
      semanticFeatures,
      semantic.coordinateSystem.origin,
    );
    if (visualIds.has(entry.visualId)) {
      fail(`The development-visual catalogue repeats ${entry.visualId}.`);
    }
    if (targetIds.has(entry.featureId)) {
      fail(
        `The development-visual catalogue repeats target ${entry.featureId}.`,
      );
    }
    visualIds.add(entry.visualId);
    targetIds.add(entry.featureId);
  }
  return frozenJson(catalogue, "development-visual catalogue");
}

/** Download, hash, parse, and validate the release-declared catalogue. */
export async function fetchVerifiedDevelopmentVisualCatalogue({
  manifest,
  manifestUrl,
  semantic,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  baseUrl = globalThis.location?.href,
}) {
  const declaration = developmentVisualDeclaration(manifest);
  const bytes = await fetchVerifiedReleaseArtifact({
    manifest,
    manifestUrl,
    artifactId: declaration.catalogueArtifactId,
    mediaType: CATALOGUE_MEDIA_TYPE,
    maximumBytes: MAX_CATALOGUE_BYTES,
    fetchImpl,
    cryptoImpl,
    baseUrl,
    urlSuffix: ".visual-catalogue.json",
  });
  let catalogue;
  try {
    catalogue = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    fail("The development-visual catalogue is not valid UTF-8 JSON.");
  }
  return validateDevelopmentVisualCatalogue({ manifest, catalogue, semantic });
}

/** Download and hash one GLB that already belongs to the active release. */
export function fetchVerifiedDevelopmentVisualArtifact({
  manifest,
  manifestUrl,
  artifactId,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  baseUrl = globalThis.location?.href,
}) {
  return fetchVerifiedReleaseArtifact({
    manifest,
    manifestUrl,
    artifactId,
    mediaType: GLB_MEDIA_TYPE,
    maximumBytes: MAX_DEVELOPMENT_GLB_BYTES,
    fetchImpl,
    cryptoImpl,
    baseUrl,
    urlSuffix: ".glb",
  });
}

/** Download and hash one release-declared validation or provenance document. */
export function fetchVerifiedDevelopmentVisualEvidenceArtifact({
  manifest,
  manifestUrl,
  artifactId,
  kind,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  baseUrl = globalThis.location?.href,
}) {
  if (!["validation", "provenance"].includes(kind)) {
    fail("The development evidence kind is unsupported.");
  }
  return fetchVerifiedReleaseArtifact({
    manifest,
    manifestUrl,
    artifactId,
    mediaType: CATALOGUE_MEDIA_TYPE,
    maximumBytes: MAX_CATALOGUE_BYTES,
    fetchImpl,
    cryptoImpl,
    baseUrl,
    urlSuffix:
      kind === "validation"
        ? ".visual-validation.json"
        : ".visual-provenance.json",
  });
}

function parseEvidenceJson(bytes, label) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail(`${label} is not valid UTF-8 JSON.`);
  }
}

function nonNegativeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${label} is invalid.`);
  return value;
}

function exactJsonEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (
    !left ||
    !right ||
    typeof left !== "object" ||
    typeof right !== "object" ||
    Array.isArray(left) !== Array.isArray(right)
  ) {
    return false;
  }
  if (Array.isArray(left)) {
    return (
      left.length === right.length &&
      left.every((value, index) => exactJsonEqual(value, right[index]))
    );
  }
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key, index) =>
        key === rightKeys[index] && exactJsonEqual(left[key], right[key]),
    )
  );
}

function validateTechnicalReport(report, entry, modelArtifact) {
  exactObject(
    report,
    [
      "schemaVersion",
      "status",
      "artifactSha256",
      "validator",
      "limits",
      "observed",
      "gates",
      "evidence",
    ],
    `Development visual ${entry.visualId} validation report`,
  );
  if (
    report.schemaVersion !== 1 ||
    report.status !== "pass" ||
    report.artifactSha256 !== entry.candidate.sha256 ||
    report.artifactSha256 !== modelArtifact.digest.slice("sha256:".length)
  ) {
    fail(`Development visual ${entry.visualId} validation binding failed.`);
  }
  exactObject(
    report.validator,
    ["id", "version", "errors", "warnings", "infos"],
    `Development visual ${entry.visualId} validator`,
  );
  boundedText(report.validator.id, "The development validator ID");
  boundedText(report.validator.version, "The development validator version");
  for (const name of ["errors", "warnings", "infos"]) {
    nonNegativeInteger(report.validator[name], `Development validator ${name}`);
  }
  if (
    report.validator.id !== "KhronosGroup glTF-Validator" ||
    report.validator.errors !== 0 ||
    report.validator.warnings !== 0
  ) {
    fail(
      `Development visual ${entry.visualId} validator did not pass cleanly.`,
    );
  }
  exactObject(
    report.limits,
    ["maxBytes", "maxTriangles", "maxMaterials", "maxTextures"],
    `Development visual ${entry.visualId} limits`,
  );
  for (const [name, value] of Object.entries(report.limits)) {
    if (!Number.isSafeInteger(value) || value < 1) {
      fail(`Development visual ${entry.visualId} limit ${name} is invalid.`);
    }
  }
  exactObject(
    report.observed,
    [
      "bytes",
      "triangleCount",
      "drawCallCount",
      "materialCount",
      "textureCount",
      "imageCount",
      "animationCount",
      "skinCount",
      "cameraCount",
    ],
    `Development visual ${entry.visualId} observations`,
  );
  for (const [name, value] of Object.entries(report.observed)) {
    nonNegativeInteger(value, `Development observation ${name}`);
  }
  if (
    report.observed.bytes !== modelArtifact.bytes ||
    report.observed.bytes > report.limits.maxBytes ||
    report.observed.triangleCount > report.limits.maxTriangles ||
    report.observed.materialCount > report.limits.maxMaterials ||
    report.observed.textureCount > report.limits.maxTextures
  ) {
    fail(`Development visual ${entry.visualId} exceeds technical limits.`);
  }
  exactObject(
    report.gates,
    ["geometry", "performance", "similarity", "privacy", "fileSafety"],
    `Development visual ${entry.visualId} gates`,
  );
  if (Object.values(report.gates).some((result) => result !== "pass")) {
    fail(`Development visual ${entry.visualId} has a non-passing gate.`);
  }
  exactObject(
    report.evidence,
    [
      "coordinateFrame",
      "envelopeFit",
      "externalResources",
      "inputMedia",
      "embeddedPersonalData",
      "brandedReferences",
      "canonicalGeographyMutation",
      "similarityBasis",
      "privacyBasis",
    ],
    `Development visual ${entry.visualId} evidence`,
  );
  const expectedEvidence = {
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
  };
  if (!exactJsonEqual(report.evidence, expectedEvidence)) {
    fail(`Development visual ${entry.visualId} evidence is unsupported.`);
  }
}

function validateProvenanceDocument(
  provenance,
  entry,
  catalogue,
  modelArtifact,
) {
  exactObject(
    provenance,
    [
      "schemaVersion",
      "worldReleaseId",
      "featureId",
      "canonicalConstraintSha256",
      "request",
      "candidate",
      "technicalValidation",
      "review",
      "publication",
      "limitations",
    ],
    `Development visual ${entry.visualId} provenance`,
  );
  if (
    provenance.schemaVersion !== 1 ||
    provenance.worldReleaseId !== catalogue.worldReleaseId ||
    provenance.featureId !== entry.featureId ||
    !SHA256_PATTERN.test(provenance.canonicalConstraintSha256) ||
    provenance.canonicalConstraintSha256 === "0".repeat(64)
  ) {
    fail(`Development visual ${entry.visualId} provenance binding failed.`);
  }
  const request = defineAssetGenerationRequest(provenance.request);
  const candidate = defineAssetCandidate(provenance.candidate, request);
  if (
    candidate.candidateId !== entry.candidate.candidateId ||
    candidate.requestId !== request.requestId ||
    candidate.artifact.mediaType !== GLB_MEDIA_TYPE ||
    candidate.artifact.sha256 !== entry.candidate.sha256 ||
    candidate.artifact.sha256 !==
      modelArtifact.digest.slice("sha256:".length) ||
    candidate.artifact.bytes !== modelArtifact.bytes ||
    !exactJsonEqual(candidate.artifact.bounds, entry.bounds) ||
    candidate.approval.status !== "pending" ||
    candidate.approval.reviewerId !== null ||
    candidate.approval.reviewedAt !== null ||
    candidate.approval.approvedSha256 !== null
  ) {
    fail(`Development visual ${entry.visualId} candidate provenance failed.`);
  }
  if (
    !exactJsonEqual(
      provenance.technicalValidation,
      entry.technicalValidation,
    ) ||
    !exactJsonEqual(provenance.review, entry.review) ||
    !exactJsonEqual(provenance.publication, entry.publication)
  ) {
    fail(`Development visual ${entry.visualId} status provenance failed.`);
  }
  if (
    !Array.isArray(provenance.limitations) ||
    provenance.limitations.length === 0 ||
    provenance.limitations.length > 16 ||
    !provenance.limitations.every(
      (limitation) =>
        typeof limitation === "string" &&
        limitation.length > 0 &&
        limitation.length <= 500 &&
        limitation === limitation.trim(),
    )
  ) {
    fail(`Development visual ${entry.visualId} limitations are invalid.`);
  }
}

function defaultContainerLoader(bytes, scene, entry) {
  return LoadAssetContainerAsync(new Uint8Array(bytes), scene, {
    pluginExtension: ".glb",
    name: entry.artifactId,
  });
}

function parentContainer(container, presentationRoot) {
  if (!presentationRoot) return;
  for (const root of container?.rootNodes ?? []) root.parent = presentationRoot;
}

function disposeContainer(container, presentationRoot = null) {
  if (presentationRoot) {
    for (const root of container?.rootNodes ?? []) {
      if (root.parent === presentationRoot) root.parent = null;
    }
  }
  try {
    container?.removeAllFromScene?.();
  } finally {
    container?.dispose?.();
  }
}

function positionContainer(container, anchor, origin) {
  if (
    !Array.isArray(container?.rootNodes) ||
    container.rootNodes.length === 0
  ) {
    fail("The development visual has no scene roots.");
  }
  const offsetX = anchor.eastingM - origin.eastingM;
  const offsetY = anchor.elevationM;
  const offsetZ = origin.northingM - anchor.northingM;
  for (const root of container.rootNodes) {
    if (
      !root?.position ||
      !Number.isFinite(root.position.x) ||
      !Number.isFinite(root.position.y) ||
      !Number.isFinite(root.position.z)
    ) {
      fail("The development visual has a non-finite scene root.");
    }
    root.position.x += offsetX;
    root.position.y += offsetY;
    root.position.z += offsetZ;
  }
  for (const material of container.materials ?? []) {
    if (!material || typeof material !== "object") continue;
    // The development surface sits on the canonical mock boundary. A small,
    // bounded depth bias keeps the technical preview visible without disabling
    // depth testing or moving geometry outside the candidate envelope.
    material.zOffset = -1;
    material.zOffsetUnits = -1;
  }
}

function normalizedError(error) {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error) return new Error(error);
  return new Error("The development visual could not be previewed.");
}

/**
 * Owns one explicit, non-publishable Babylon development overlay. It never
 * reads Creator uploads/quarantine and never hides or mutates canonical tiles.
 */
export function createBabylonDevelopmentVisualPreview({
  scene,
  manifest,
  manifestUrl,
  catalogue: inputCatalogue,
  semantic,
  fetchArtifact = (entry) =>
    fetchVerifiedDevelopmentVisualArtifact({
      manifest,
      manifestUrl,
      artifactId: entry.artifactId,
    }),
  fetchEvidence = (entry, kind) =>
    fetchVerifiedDevelopmentVisualEvidenceArtifact({
      manifest,
      manifestUrl,
      artifactId:
        kind === "validation"
          ? entry.validationArtifactId
          : entry.provenanceArtifactId,
      kind,
    }),
  loadContainer = defaultContainerLoader,
  onChange = () => {},
  presentationRoot = null,
}) {
  if (
    !scene ||
    typeof manifestUrl !== "string" ||
    typeof fetchArtifact !== "function" ||
    typeof fetchEvidence !== "function" ||
    typeof loadContainer !== "function" ||
    typeof onChange !== "function" ||
    (presentationRoot !== null && typeof presentationRoot !== "object")
  ) {
    fail("The Babylon development-visual loader ports are invalid.");
  }
  const catalogue = validateDevelopmentVisualCatalogue({
    manifest,
    catalogue: inputCatalogue,
    semantic,
  });
  const byFeature = new Map(
    catalogue.entries.map((entry) => [entry.featureId, entry]),
  );
  const origin = semantic.coordinateSystem.origin;
  let active = null;
  let pending = null;
  let sequence = 0;
  let errorCount = 0;
  let lastError = null;
  let disposed = false;

  function snapshot() {
    return Object.freeze({
      schemaVersion: 1,
      sequence,
      state: disposed
        ? "disposed"
        : pending
          ? "loading"
          : active
            ? lastError
              ? "degraded"
              : "ready"
            : lastError
              ? "error"
              : "empty",
      availableFeatureIds: Object.freeze([...byFeature.keys()].sort()),
      activeFeatureId: active?.entry.featureId ?? null,
      activeVisualId: active?.entry.visualId ?? null,
      pendingFeatureId: pending?.entry.featureId ?? null,
      errorCount,
      lastError,
    });
  }

  function emit() {
    try {
      onChange(snapshot());
    } catch (error) {
      console.error(
        "Vincity development-visual status callback failed.",
        error,
      );
    }
  }

  function entrySummary(entry) {
    if (!entry) return null;
    return Object.freeze({
      schemaVersion: 1,
      visualId: entry.visualId,
      featureId: entry.featureId,
      kind: entry.kind,
      presentation: entry.presentation,
      label: entry.labels,
      worldReleaseId: catalogue.worldReleaseId,
      developmentOnly: true,
      reviewStatus: entry.review.status,
      publicationStatus: entry.publication.status,
      technicalValidation: entry.technicalValidation,
    });
  }

  return Object.freeze({
    getSnapshot: snapshot,
    getDevelopmentVisualForFeature(featureId) {
      return entrySummary(byFeature.get(featureId));
    },
    async previewFeature(featureId) {
      if (disposed) fail("The development-visual loader is disposed.");
      const entry = byFeature.get(featureId);
      if (!entry)
        return Object.freeze({ status: "unavailable", snapshot: snapshot() });
      if (active?.entry.visualId === entry.visualId && !pending) {
        return Object.freeze({ status: "visible", snapshot: snapshot() });
      }
      const requestSequence = ++sequence;
      pending = { entry, requestSequence };
      lastError = null;
      emit();
      let container = null;
      try {
        const [validationBytes, provenanceBytes] = await Promise.all([
          fetchEvidence(entry, "validation"),
          fetchEvidence(entry, "provenance"),
        ]);
        if (disposed || pending?.requestSequence !== requestSequence) {
          return Object.freeze({ status: "stale", snapshot: snapshot() });
        }
        const modelArtifact = artifactFromManifest(
          manifest,
          entry.artifactId,
          GLB_MEDIA_TYPE,
          MAX_DEVELOPMENT_GLB_BYTES,
          ".glb",
        );
        validateTechnicalReport(
          parseEvidenceJson(
            validationBytes,
            `Development visual ${entry.visualId} validation report`,
          ),
          entry,
          modelArtifact,
        );
        validateProvenanceDocument(
          parseEvidenceJson(
            provenanceBytes,
            `Development visual ${entry.visualId} provenance`,
          ),
          entry,
          catalogue,
          modelArtifact,
        );
        const bytes = await fetchArtifact(entry);
        if (disposed || pending?.requestSequence !== requestSequence) {
          return Object.freeze({ status: "stale", snapshot: snapshot() });
        }
        container = await loadContainer(bytes, scene, entry);
        if (disposed || pending?.requestSequence !== requestSequence) {
          disposeContainer(container);
          container = null;
          return Object.freeze({ status: "stale", snapshot: snapshot() });
        }
        positionContainer(container, entry.anchor, origin);
        container.addAllToScene();
        parentContainer(container, presentationRoot);
        const previous = active;
        active = { container, entry };
        container = null;
        pending = null;
        lastError = null;
        if (previous) disposeContainer(previous.container, presentationRoot);
        emit();
        return Object.freeze({ status: "visible", snapshot: snapshot() });
      } catch (caught) {
        if (container) disposeContainer(container, presentationRoot);
        const error = normalizedError(caught);
        if (pending?.requestSequence === requestSequence) pending = null;
        errorCount += 1;
        lastError = Object.freeze({
          featureId: entry.featureId,
          visualId: entry.visualId,
          message: error.message,
        });
        emit();
        return Object.freeze({ status: "failed", error, snapshot: snapshot() });
      }
    },
    clear() {
      if (disposed) return snapshot();
      sequence += 1;
      pending = null;
      if (active) disposeContainer(active.container, presentationRoot);
      active = null;
      lastError = null;
      emit();
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      sequence += 1;
      pending = null;
      if (active) disposeContainer(active.container, presentationRoot);
      active = null;
      lastError = null;
      disposed = true;
      emit();
      return snapshot();
    },
  });
}

export const DEVELOPMENT_VISUAL_PREVIEW_LIMITS = Object.freeze({
  catalogueArtifactId: CATALOGUE_ARTIFACT_ID,
  maxCatalogueBytes: MAX_CATALOGUE_BYTES,
  maxGlbBytes: MAX_DEVELOPMENT_GLB_BYTES,
  maxEntries: MAX_CATALOGUE_ENTRIES,
});
