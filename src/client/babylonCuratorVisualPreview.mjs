// @ts-check

import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import "@babylonjs/loaders/glTF/index.js";
import { frozenJson } from "../engine/contracts.mjs";

const CATALOGUE_ARTIFACT_ID = "curator-visual-catalogue";
const JSON_MEDIA_TYPE = "application/json";
const GLB_MEDIA_TYPE = "model/gltf-binary";
const SIMULATION_CRS = "EPSG:32649";
const LOCAL_AXES = "X=east, Y=up, -Z=north";
const MAX_JSON_BYTES = 256 * 1024;
const MAX_GLB_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 16;
const ENVELOPE_TOLERANCE_M = 0.05;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const CURATOR_LABELS = Object.freeze({
  vi: "Bản xem trước dành cho giám tuyển — chưa được duyệt",
  en: "Curator preview — not approved",
});
const KARTAVIEW_ATTRIBUTION = Object.freeze({
  text: "© Grab and KartaView Contributors",
  licenseId: "CC-BY-SA-4.0",
});
const EXPECTED_GATES = Object.freeze({
  geometry: "pass",
  performance: "pass",
  fileSafety: "pass",
  privacy: "review",
  rights: "review",
  similarity: "review",
});
const EXPECTED_LIMITS = Object.freeze({
  maxBytes: MAX_GLB_BYTES,
  maxTriangles: 10_000,
  maxMaterials: 8,
  maxTextures: 8,
});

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

function identifier(value, label) {
  if (
    typeof value !== "string" ||
    value.length > 180 ||
    !IDENTIFIER_PATTERN.test(value)
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function boundedText(value, label, maximum = 500) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > maximum ||
    value !== value.trim() ||
    value !== value.normalize("NFC") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function exactJson(left, right) {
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
      left.every((value, index) => exactJson(value, right[index]))
    );
  }
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key, index) =>
        key === rightKeys[index] && exactJson(left[key], right[key]),
    )
  );
}

function declaration(manifest) {
  exactObject(
    manifest?.curatorVisualPreview,
    [
      "schemaVersion",
      "developmentOnly",
      "inspectionOnly",
      "reviewStatus",
      "publicationStatus",
      "catalogueArtifactId",
    ],
    "The curator-preview declaration",
  );
  const value = manifest.curatorVisualPreview;
  if (
    manifest.status !== "preview" ||
    value.schemaVersion !== 1 ||
    value.developmentOnly !== true ||
    value.inspectionOnly !== true ||
    value.reviewStatus !== "pending" ||
    value.publicationStatus !== "not-published" ||
    value.catalogueArtifactId !== CATALOGUE_ARTIFACT_ID
  ) {
    fail("The curator-preview declaration is unsupported.");
  }
  identifier(manifest.releaseId, "The curator-preview world release ID");
  identifier(manifest.packId, "The curator-preview pack ID");
  return value;
}

function artifactDescriptor(
  manifest,
  artifactId,
  mediaType,
  maximumBytes,
  suffix,
) {
  declaration(manifest);
  identifier(artifactId, "The curator-preview artifact ID");
  if (!Array.isArray(manifest.artifacts)) {
    fail("The world artifact catalogue is invalid.");
  }
  const matches = manifest.artifacts.filter(({ id }) => id === artifactId);
  if (matches.length !== 1) {
    fail(`The world must declare exactly one ${artifactId} artifact.`);
  }
  const artifact = matches[0];
  exactObject(
    artifact,
    ["id", "mediaType", "digest", "bytes", "url"],
    `The ${artifactId} artifact`,
  );
  const digest = artifact.digest?.slice("sha256:".length);
  const expectedUrl = `objects/${digest}${suffix}`;
  if (
    artifact.mediaType !== mediaType ||
    !Number.isSafeInteger(artifact.bytes) ||
    artifact.bytes < 1 ||
    artifact.bytes > maximumBytes ||
    !DIGEST_PATTERN.test(artifact.digest) ||
    artifact.url !== expectedUrl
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
    artifactAddress.origin !== manifestAddress.origin ||
    artifactAddress.username ||
    artifactAddress.password ||
    artifactAddress.search ||
    artifactAddress.hash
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

async function fetchVerifiedArtifact({
  manifest,
  manifestUrl,
  artifactId,
  mediaType,
  maximumBytes,
  suffix,
  fetchImpl,
  cryptoImpl,
  baseUrl,
}) {
  const artifact = artifactDescriptor(
    manifest,
    artifactId,
    mediaType,
    maximumBytes,
    suffix,
  );
  if (
    typeof manifestUrl !== "string" ||
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function" ||
    typeof baseUrl !== "string"
  ) {
    fail("Verified curator-preview loading is unavailable.");
  }
  const response = await fetchImpl(
    artifactUrl(manifestUrl, artifact, baseUrl),
    {
      cache: "no-store",
      credentials: "same-origin",
    },
  );
  if (!response?.ok || typeof response.arrayBuffer !== "function") {
    fail(`${artifact.id} returned ${response?.status || 0}.`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== artifact.bytes) {
    fail(`${artifact.id} failed its byte-size check.`);
  }
  if (artifact.digest !== `sha256:${await sha256(bytes, cryptoImpl)}`) {
    fail(`${artifact.id} failed its SHA-256 check.`);
  }
  return bytes;
}

function anchor(value, label) {
  exactObject(value, ["crs", "eastingM", "northingM", "elevationM"], label);
  if (
    value.crs !== SIMULATION_CRS ||
    !Number.isFinite(value.eastingM) ||
    !Number.isFinite(value.northingM) ||
    !Number.isFinite(value.elevationM)
  ) {
    fail(`${label} is invalid.`);
  }
}

function bounds(value, label) {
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
}

function inside(value, minimum, maximum) {
  return (
    value >= minimum - ENVELOPE_TOLERANCE_M &&
    value <= maximum + ENVELOPE_TOLERANCE_M
  );
}

function canonicalEnvelope(feature, origin) {
  if (
    feature?.kind !== "building" ||
    !Array.isArray(feature.localGeometry) ||
    feature.localGeometry.length < 4 ||
    feature.localGeometry.some(
      (point) =>
        !Number.isFinite(point?.x) ||
        !Number.isFinite(point?.y) ||
        !Number.isFinite(point?.z),
    ) ||
    !Number.isFinite(feature.properties?.heightM) ||
    feature.properties.heightM <= 0
  ) {
    fail(`Curator-preview target ${feature?.id || "unknown"} is invalid.`);
  }
  const eastings = feature.localGeometry.map(({ x }) => origin.eastingM + x);
  const northings = feature.localGeometry.map(({ z }) => origin.northingM - z);
  const baseElevationM = Math.min(...feature.localGeometry.map(({ y }) => y));
  return {
    minEastingM: Math.min(...eastings),
    minNorthingM: Math.min(...northings),
    minElevationM: baseElevationM,
    maxEastingM: Math.max(...eastings),
    maxNorthingM: Math.max(...northings),
    maxElevationM: baseElevationM + feature.properties.heightM,
  };
}

function validateEnvelope(entry, feature, origin) {
  const canonical = canonicalEnvelope(feature, origin);
  for (const [minimumName, maximumName] of [
    ["minEastingM", "maxEastingM"],
    ["minNorthingM", "maxNorthingM"],
    ["minElevationM", "maxElevationM"],
  ]) {
    if (
      !inside(
        entry.bounds[minimumName],
        canonical[minimumName],
        canonical[maximumName],
      ) ||
      !inside(
        entry.bounds[maximumName],
        canonical[minimumName],
        canonical[maximumName],
      )
    ) {
      fail(`Curator visual ${entry.visualId} exceeds its building envelope.`);
    }
  }
  if (
    !inside(
      entry.anchor.eastingM,
      entry.bounds.minEastingM,
      entry.bounds.maxEastingM,
    ) ||
    !inside(
      entry.anchor.northingM,
      entry.bounds.minNorthingM,
      entry.bounds.maxNorthingM,
    ) ||
    !inside(
      entry.anchor.elevationM,
      entry.bounds.minElevationM,
      entry.bounds.maxElevationM,
    )
  ) {
    fail(`Curator visual ${entry.visualId} has an invalid anchor.`);
  }
}

function pendingReview(value, label) {
  exactObject(
    value,
    ["status", "reviewerId", "reviewedAt", "approvedSha256"],
    label,
  );
  if (
    value.status !== "pending" ||
    value.reviewerId !== null ||
    value.reviewedAt !== null ||
    value.approvedSha256 !== null
  ) {
    fail(`${label} must remain pending.`);
  }
}

function notPublished(value, label) {
  exactObject(value, ["status", "worldReleaseId"], label);
  if (value.status !== "not-published" || value.worldReleaseId !== null) {
    fail(`${label} must remain unpublished.`);
  }
}

function gates(value, label) {
  exactObject(value, Object.keys(EXPECTED_GATES), label);
  if (!exactJson(value, EXPECTED_GATES)) {
    fail(`${label} cannot claim approval or completed human review.`);
  }
}

function attribution(value, label) {
  exactObject(value, ["text", "licenseId"], label);
  if (!exactJson(value, KARTAVIEW_ATTRIBUTION)) {
    fail(`${label} is unsupported.`);
  }
}

function validateEntry(entry, manifest, features, origin) {
  exactObject(
    entry,
    [
      "visualId",
      "featureId",
      "kind",
      "presentation",
      "artifactId",
      "inspectionArtifactId",
      "anchor",
      "bounds",
      "candidate",
      "gates",
      "review",
      "publication",
      "labels",
      "attribution",
    ],
    "A curator-preview entry",
  );
  identifier(entry.visualId, "The curator visual ID");
  identifier(entry.featureId, "The curator visual feature ID");
  if (
    entry.kind !== "building-exterior" ||
    entry.presentation !== "overlay-canonical-mock"
  ) {
    fail(`Curator visual ${entry.visualId} has an unsupported presentation.`);
  }
  const model = artifactDescriptor(
    manifest,
    entry.artifactId,
    GLB_MEDIA_TYPE,
    MAX_GLB_BYTES,
    ".glb",
  );
  const inspection = artifactDescriptor(
    manifest,
    entry.inspectionArtifactId,
    JSON_MEDIA_TYPE,
    MAX_JSON_BYTES,
    ".curator-inspection.json",
  );
  if (new Set([CATALOGUE_ARTIFACT_ID, model.id, inspection.id]).size !== 3) {
    fail(`Curator visual ${entry.visualId} must use distinct artifacts.`);
  }
  anchor(entry.anchor, `Curator visual ${entry.visualId} anchor`);
  bounds(entry.bounds, `Curator visual ${entry.visualId} bounds`);
  exactObject(
    entry.candidate,
    ["candidateId", "sha256", "status"],
    `Curator visual ${entry.visualId} candidate`,
  );
  identifier(entry.candidate.candidateId, "The sanitized preview candidate ID");
  if (
    !entry.candidate.candidateId.startsWith("curator-preview-") ||
    !SHA256_PATTERN.test(entry.candidate.sha256) ||
    entry.candidate.sha256 !== model.digest.slice("sha256:".length) ||
    entry.candidate.status !== "inspection-only"
  ) {
    fail(`Curator visual ${entry.visualId} candidate binding is invalid.`);
  }
  gates(entry.gates, `Curator visual ${entry.visualId} gates`);
  pendingReview(entry.review, `Curator visual ${entry.visualId} review`);
  notPublished(
    entry.publication,
    `Curator visual ${entry.visualId} publication`,
  );
  exactObject(entry.labels, ["vi", "en"], "Curator-preview labels");
  if (!exactJson(entry.labels, CURATOR_LABELS)) {
    fail(`Curator visual ${entry.visualId} labels are unsupported.`);
  }
  attribution(
    entry.attribution,
    `Curator visual ${entry.visualId} attribution`,
  );
  const feature = features.get(entry.featureId);
  if (!feature) {
    fail(`Curator visual ${entry.visualId} targets an unknown feature.`);
  }
  validateEnvelope(entry, feature, origin);
  return entry;
}

/** Validate the sanitized, local-only catalogue against the active world. */
export function validateCuratorVisualCatalogue({
  manifest,
  catalogue,
  semantic,
}) {
  declaration(manifest);
  exactObject(
    catalogue,
    [
      "schemaVersion",
      "worldReleaseId",
      "packId",
      "developmentOnly",
      "inspectionOnly",
      "reviewStatus",
      "publicationStatus",
      "coordinateSystem",
      "entries",
    ],
    "The curator-preview catalogue",
  );
  if (
    catalogue.schemaVersion !== 1 ||
    catalogue.worldReleaseId !== manifest.releaseId ||
    catalogue.packId !== manifest.packId ||
    catalogue.developmentOnly !== true ||
    catalogue.inspectionOnly !== true ||
    catalogue.reviewStatus !== "pending" ||
    catalogue.publicationStatus !== "not-published"
  ) {
    fail("The curator-preview catalogue does not match the active world.");
  }
  exactObject(
    catalogue.coordinateSystem,
    ["crs", "localAxes"],
    "The curator-preview coordinate system",
  );
  if (
    catalogue.coordinateSystem.crs !== SIMULATION_CRS ||
    catalogue.coordinateSystem.localAxes !== LOCAL_AXES
  ) {
    fail("The curator-preview coordinate system is unsupported.");
  }
  if (
    semantic?.releaseId !== manifest.releaseId ||
    semantic?.packId !== manifest.packId ||
    semantic?.coordinateSystem?.gameplayCrs !== SIMULATION_CRS ||
    semantic?.coordinateSystem?.localAxes !== LOCAL_AXES ||
    semantic?.coordinateSystem?.origin?.crs !== SIMULATION_CRS ||
    !Number.isFinite(semantic.coordinateSystem.origin.eastingM) ||
    !Number.isFinite(semantic.coordinateSystem.origin.northingM) ||
    !Array.isArray(semantic.features)
  ) {
    fail("The semantic scene cannot authorize curator visual targets.");
  }
  if (
    !Array.isArray(catalogue.entries) ||
    catalogue.entries.length < 1 ||
    catalogue.entries.length > MAX_ENTRIES
  ) {
    fail("The curator-preview catalogue entry list is invalid.");
  }
  const features = new Map();
  for (const feature of semantic.features) {
    if (typeof feature?.id !== "string" || features.has(feature.id)) {
      fail("The semantic scene has invalid or duplicate feature IDs.");
    }
    features.set(feature.id, feature);
  }
  const visualIds = new Set();
  const featureIds = new Set();
  for (const entry of catalogue.entries) {
    validateEntry(entry, manifest, features, semantic.coordinateSystem.origin);
    if (visualIds.has(entry.visualId) || featureIds.has(entry.featureId)) {
      fail("The curator-preview catalogue repeats a visual or target.");
    }
    visualIds.add(entry.visualId);
    featureIds.add(entry.featureId);
  }
  return frozenJson(catalogue, "curator-preview catalogue");
}

/** Fetch only the sanitized catalogue. Candidate GLBs remain lazy. */
export async function fetchVerifiedCuratorVisualCatalogue({
  manifest,
  manifestUrl,
  semantic,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  baseUrl = globalThis.location?.href,
}) {
  const extension = declaration(manifest);
  const bytes = await fetchVerifiedArtifact({
    manifest,
    manifestUrl,
    artifactId: extension.catalogueArtifactId,
    mediaType: JSON_MEDIA_TYPE,
    maximumBytes: MAX_JSON_BYTES,
    suffix: ".curator-catalogue.json",
    fetchImpl,
    cryptoImpl,
    baseUrl,
  });
  let catalogue;
  try {
    catalogue = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    fail("The curator-preview catalogue is not valid UTF-8 JSON.");
  }
  return validateCuratorVisualCatalogue({ manifest, catalogue, semantic });
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail(`${label} is not valid UTF-8 JSON.`);
  }
}

function nonNegativeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${label} is invalid.`);
}

function validateInspectionReport(report, entry, catalogue, modelArtifact) {
  exactObject(
    report,
    [
      "schemaVersion",
      "worldReleaseId",
      "packId",
      "featureId",
      "candidateId",
      "artifactSha256",
      "normalization",
      "validator",
      "limits",
      "observed",
      "gates",
      "evidence",
      "review",
      "publication",
      "limitations",
      "attribution",
    ],
    `Curator visual ${entry.visualId} inspection report`,
  );
  if (
    report.schemaVersion !== 1 ||
    report.worldReleaseId !== catalogue.worldReleaseId ||
    report.packId !== catalogue.packId ||
    report.featureId !== entry.featureId ||
    report.candidateId !== entry.candidate.candidateId ||
    report.artifactSha256 !== entry.candidate.sha256 ||
    report.artifactSha256 !== modelArtifact.digest.slice("sha256:".length)
  ) {
    fail(`Curator visual ${entry.visualId} inspection binding failed.`);
  }
  exactObject(report.normalization, ["id", "version"], "Normalization");
  if (
    report.normalization.id !== "licensed-curator-preview-redaction" ||
    report.normalization.version !== "1.0.0"
  ) {
    fail(`Curator visual ${entry.visualId} normalization is unsupported.`);
  }
  exactObject(
    report.validator,
    ["id", "version", "errors", "warnings", "infos"],
    "Curator-preview validator",
  );
  boundedText(
    report.validator.version,
    "Curator-preview validator version",
    80,
  );
  if (
    report.validator.id !== "KhronosGroup glTF-Validator" ||
    report.validator.errors !== 0 ||
    report.validator.warnings !== 0
  ) {
    fail(`Curator visual ${entry.visualId} did not validate cleanly.`);
  }
  nonNegativeInteger(report.validator.infos, "Curator-preview validator infos");
  exactObject(report.limits, Object.keys(EXPECTED_LIMITS), "Inspection limits");
  if (!exactJson(report.limits, EXPECTED_LIMITS)) {
    fail(`Curator visual ${entry.visualId} limits are unsupported.`);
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
    "Inspection observations",
  );
  for (const [name, value] of Object.entries(report.observed)) {
    nonNegativeInteger(value, `Inspection observation ${name}`);
  }
  if (
    report.observed.bytes !== modelArtifact.bytes ||
    report.observed.bytes > report.limits.maxBytes ||
    report.observed.triangleCount > report.limits.maxTriangles ||
    report.observed.materialCount > report.limits.maxMaterials ||
    report.observed.textureCount > report.limits.maxTextures ||
    report.observed.animationCount !== 0 ||
    report.observed.skinCount !== 0 ||
    report.observed.cameraCount !== 0
  ) {
    fail(`Curator visual ${entry.visualId} exceeds inspection limits.`);
  }
  gates(report.gates, `Curator visual ${entry.visualId} report gates`);
  if (!exactJson(report.gates, entry.gates)) {
    fail(`Curator visual ${entry.visualId} gate binding failed.`);
  }
  const expectedEvidence = {
    coordinateFrame: "feature-anchor-local EPSG:32649",
    envelopeFit: "pass",
    externalResources: 0,
    sourcePixelsEmbedded: false,
    exactFacadeReconstruction: false,
    privateSourceMetadataEmbedded: false,
    canonicalGeographyMutation: false,
  };
  exactObject(
    report.evidence,
    Object.keys(expectedEvidence),
    "Inspection evidence",
  );
  if (!exactJson(report.evidence, expectedEvidence)) {
    fail(`Curator visual ${entry.visualId} inspection evidence is unsafe.`);
  }
  pendingReview(
    report.review,
    `Curator visual ${entry.visualId} report review`,
  );
  notPublished(
    report.publication,
    `Curator visual ${entry.visualId} report publication`,
  );
  if (
    !exactJson(report.review, entry.review) ||
    !exactJson(report.publication, entry.publication)
  ) {
    fail(`Curator visual ${entry.visualId} lifecycle binding failed.`);
  }
  if (
    !Array.isArray(report.limitations) ||
    report.limitations.length < 1 ||
    report.limitations.length > 16
  ) {
    fail(`Curator visual ${entry.visualId} limitations are invalid.`);
  }
  for (const limitation of report.limitations) {
    boundedText(limitation, "A curator-preview limitation");
  }
  attribution(report.attribution, "Inspection attribution");
  if (!exactJson(report.attribution, entry.attribution)) {
    fail(`Curator visual ${entry.visualId} attribution binding failed.`);
  }
}

function glbJson(bytes, entry) {
  const buffer = new Uint8Array(bytes);
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  if (
    buffer.byteLength < 28 ||
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== buffer.byteLength ||
    view.getUint32(16, true) !== 0x4e4f534a
  ) {
    fail(`Curator visual ${entry.visualId} is not a complete GLB 2 file.`);
  }
  const jsonLength = view.getUint32(12, true);
  if (jsonLength < 2 || 20 + jsonLength > buffer.byteLength) {
    fail(`Curator visual ${entry.visualId} has an invalid JSON chunk.`);
  }
  let document;
  try {
    document = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        buffer.subarray(20, 20 + jsonLength),
      ),
    );
  } catch {
    fail(`Curator visual ${entry.visualId} has invalid GLB JSON.`);
  }
  const serialized = JSON.stringify(document);
  if (
    document?.asset?.version !== "2.0" ||
    /https?:|sourceItemId|sourceImageSha256|descriptorSha256|observation(?:Id|Sha256)|capturedAt|observedAt|(?:^|["'])seed["']|quarantineId|foundry-/i.test(
      serialized,
    )
  ) {
    fail(`Curator visual ${entry.visualId} exposes unsupported source data.`);
  }
  const pending = [document];
  while (pending.length > 0) {
    const value = pending.pop();
    if (!value || typeof value !== "object") continue;
    if (Object.hasOwn(value, "uri")) {
      fail(`Curator visual ${entry.visualId} contains an external resource.`);
    }
    pending.push(...Object.values(value));
  }
  const binding = document.extras?.featureBinding;
  if (
    binding?.featureId !== entry.featureId ||
    binding?.presentation !== "overlay-canonical-mock" ||
    binding?.canonicalGeographyMutation !== false
  ) {
    fail(`Curator visual ${entry.visualId} feature binding is invalid.`);
  }
  if (!exactJson(document.extras?.origin, entry.anchor)) {
    fail(`Curator visual ${entry.visualId} origin binding is invalid.`);
  }
  return document;
}

function validateGlbBounds(document, entry) {
  const positionBounds = (document.meshes || []).flatMap((mesh) =>
    (mesh.primitives || []).map(
      (primitive) => document.accessors?.[primitive.attributes?.POSITION],
    ),
  );
  if (
    positionBounds.length === 0 ||
    positionBounds.some(
      (value) =>
        value?.type !== "VEC3" ||
        !Array.isArray(value.min) ||
        !Array.isArray(value.max) ||
        value.min.length !== 3 ||
        value.max.length !== 3 ||
        [...value.min, ...value.max].some((number) => !Number.isFinite(number)),
    )
  ) {
    fail(`Curator visual ${entry.visualId} has invalid position bounds.`);
  }
  const local = {
    minX: Math.min(...positionBounds.map(({ min }) => min[0])),
    minY: Math.min(...positionBounds.map(({ min }) => min[1])),
    minZ: Math.min(...positionBounds.map(({ min }) => min[2])),
    maxX: Math.max(...positionBounds.map(({ max }) => max[0])),
    maxY: Math.max(...positionBounds.map(({ max }) => max[1])),
    maxZ: Math.max(...positionBounds.map(({ max }) => max[2])),
  };
  const observed = {
    minEastingM: entry.anchor.eastingM + local.minX,
    minNorthingM: entry.anchor.northingM - local.maxZ,
    minElevationM: entry.anchor.elevationM + local.minY,
    maxEastingM: entry.anchor.eastingM + local.maxX,
    maxNorthingM: entry.anchor.northingM - local.minZ,
    maxElevationM: entry.anchor.elevationM + local.maxY,
  };
  for (const [minimumName, maximumName] of [
    ["minEastingM", "maxEastingM"],
    ["minNorthingM", "maxNorthingM"],
    ["minElevationM", "maxElevationM"],
  ]) {
    if (
      !inside(
        observed[minimumName],
        entry.bounds[minimumName],
        entry.bounds[maximumName],
      ) ||
      !inside(
        observed[maximumName],
        entry.bounds[minimumName],
        entry.bounds[maximumName],
      )
    ) {
      fail(`Curator visual ${entry.visualId} GLB exceeds declared bounds.`);
    }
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

function positionContainer(container, entry, origin) {
  if (!Array.isArray(container?.rootNodes) || container.rootNodes.length < 1) {
    fail(`Curator visual ${entry.visualId} has no scene roots.`);
  }
  const offsetX = entry.anchor.eastingM - origin.eastingM;
  const offsetY = entry.anchor.elevationM;
  const offsetZ = origin.northingM - entry.anchor.northingM;
  for (const root of container.rootNodes) {
    if (
      !root?.position ||
      !Number.isFinite(root.position.x) ||
      !Number.isFinite(root.position.y) ||
      !Number.isFinite(root.position.z)
    ) {
      fail(`Curator visual ${entry.visualId} has an invalid scene root.`);
    }
    root.position.x += offsetX;
    root.position.y += offsetY;
    root.position.z += offsetZ;
  }
  for (const material of container.materials || []) {
    if (!material || typeof material !== "object") continue;
    material.zOffset = -1;
    material.zOffsetUnits = -1;
  }
}

function normalizedError(value) {
  if (value instanceof Error) return value;
  return new Error("The quarantined curator visual could not be inspected.");
}

/**
 * Own one local-only, unapproved overlay. The normalized GLB and its report are
 * fetched with no-store only after an explicit previewFeature call.
 */
export function createBabylonCuratorVisualPreview({
  scene,
  manifest,
  manifestUrl,
  catalogue: inputCatalogue,
  semantic,
  fetchModel = (entry) =>
    fetchVerifiedArtifact({
      manifest,
      manifestUrl,
      artifactId: entry.artifactId,
      mediaType: GLB_MEDIA_TYPE,
      maximumBytes: MAX_GLB_BYTES,
      suffix: ".glb",
      fetchImpl: globalThis.fetch,
      cryptoImpl: globalThis.crypto,
      baseUrl: globalThis.location?.href,
    }),
  fetchInspection = (entry) =>
    fetchVerifiedArtifact({
      manifest,
      manifestUrl,
      artifactId: entry.inspectionArtifactId,
      mediaType: JSON_MEDIA_TYPE,
      maximumBytes: MAX_JSON_BYTES,
      suffix: ".curator-inspection.json",
      fetchImpl: globalThis.fetch,
      cryptoImpl: globalThis.crypto,
      baseUrl: globalThis.location?.href,
    }),
  loadContainer = defaultContainerLoader,
  onChange = () => {},
  presentationRoot = null,
}) {
  if (
    !scene ||
    typeof manifestUrl !== "string" ||
    typeof fetchModel !== "function" ||
    typeof fetchInspection !== "function" ||
    typeof loadContainer !== "function" ||
    typeof onChange !== "function" ||
    (presentationRoot !== null && typeof presentationRoot !== "object")
  ) {
    fail("The Babylon curator-preview ports are invalid.");
  }
  const catalogue = validateCuratorVisualCatalogue({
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
              : "visible"
            : lastError
              ? "error"
              : "ready",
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
      console.error("Vincity curator-preview status callback failed.", error);
    }
  }

  function summary(entry) {
    if (!entry) return null;
    return Object.freeze({
      schemaVersion: 1,
      visualId: entry.visualId,
      featureId: entry.featureId,
      label: Object.freeze({ ...entry.labels }),
      worldReleaseId: catalogue.worldReleaseId,
      packId: catalogue.packId,
      developmentOnly: true,
      inspectionOnly: true,
      gates: Object.freeze({ ...entry.gates }),
      reviewStatus: entry.review.status,
      publicationStatus: entry.publication.status,
      attribution: Object.freeze({ ...entry.attribution }),
    });
  }

  return Object.freeze({
    getSnapshot: snapshot,
    getCuratorVisualForFeature(featureId) {
      return summary(byFeature.get(featureId));
    },
    async previewFeature(featureId) {
      if (disposed) fail("The curator-preview loader is disposed.");
      const entry = byFeature.get(featureId);
      if (!entry) {
        return Object.freeze({ status: "unavailable", snapshot: snapshot() });
      }
      if (active?.entry.visualId === entry.visualId && !pending) {
        return Object.freeze({ status: "visible", snapshot: snapshot() });
      }
      const requestSequence = ++sequence;
      pending = { entry, requestSequence };
      lastError = null;
      emit();
      let container = null;
      try {
        const inspectionBytes = await fetchInspection(entry);
        if (disposed || pending?.requestSequence !== requestSequence) {
          return Object.freeze({ status: "stale", snapshot: snapshot() });
        }
        const modelArtifact = artifactDescriptor(
          manifest,
          entry.artifactId,
          GLB_MEDIA_TYPE,
          MAX_GLB_BYTES,
          ".glb",
        );
        validateInspectionReport(
          parseJson(
            inspectionBytes,
            `Curator visual ${entry.visualId} inspection report`,
          ),
          entry,
          catalogue,
          modelArtifact,
        );
        const modelBytes = await fetchModel(entry);
        if (disposed || pending?.requestSequence !== requestSequence) {
          return Object.freeze({ status: "stale", snapshot: snapshot() });
        }
        const document = glbJson(modelBytes, entry);
        validateGlbBounds(document, entry);
        container = await loadContainer(modelBytes, scene, entry);
        if (disposed || pending?.requestSequence !== requestSequence) {
          disposeContainer(container);
          container = null;
          return Object.freeze({ status: "stale", snapshot: snapshot() });
        }
        positionContainer(container, entry, origin);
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

export const CURATOR_VISUAL_PREVIEW_LIMITS = Object.freeze({
  catalogueArtifactId: CATALOGUE_ARTIFACT_ID,
  maxCatalogueBytes: MAX_JSON_BYTES,
  maxGlbBytes: MAX_GLB_BYTES,
  maxEntries: MAX_ENTRIES,
});
