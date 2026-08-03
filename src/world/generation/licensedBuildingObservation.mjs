// @ts-check

import { createHash } from "node:crypto";
import {
  EngineContractError,
  assertIdentifier,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const PROVIDERS = new Set(["kartaview"]);
const LICENSES = new Map([
  ["CC-BY-SA-4.0", "https://creativecommons.org/licenses/by-sa/4.0/"],
  ["etalab-2.0", "https://www.etalab.gouv.fr/licence-ouverte-open-licence/"],
  ["project-original", "https://vincity.invalid/licenses/project-original"],
]);
const PROHIBITED_SOURCE_PATTERN =
  /google\s*(?:maps?|earth)|street\s*view|maps\.google|googleusercontent|ggpht/i;

const OBSERVATION_KEYS = Object.freeze([
  "schemaVersion",
  "observationId",
  "worldReleaseId",
  "packId",
  "featureId",
  "canonicalConstraintSha256",
  "source",
  "image",
  "descriptor",
  "permissions",
  "privacy",
  "review",
]);
const SOURCE_KEYS = Object.freeze([
  "sourceRegistryId",
  "providerId",
  "itemId",
  "capturedAt",
  "observedAt",
  "licenseId",
  "licenseUrl",
  "attribution",
  "termsUrl",
]);
const IMAGE_KEYS = Object.freeze(["sha256", "bytes", "mediaType"]);
const PERMISSION_KEYS = Object.freeze([
  "commercialUse",
  "modify",
  "redistribute",
  "offlineCache",
  "generatorUse",
]);
const PRIVACY_KEYS = Object.freeze([
  "providerBlurred",
  "faces",
  "licensePlates",
  "sensitiveDetails",
]);
const REVIEW_KEYS = Object.freeze(["status", "reviewerId", "reviewedAt"]);

function fail(code, message) {
  throw new EngineContractError(code, message);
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

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function exactObject(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_building_observation", `${label} must be an object.`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(
      "invalid_building_observation",
      `${label} contains unsupported fields.`,
    );
  }
}

function boundedText(value, label, maximum = 256) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > maximum ||
    value !== value.normalize("NFC") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    fail("invalid_building_observation", `${label} must be bounded NFC text.`);
  }
  if (PROHIBITED_SOURCE_PATTERN.test(value)) {
    fail(
      "restricted_building_observation_source",
      `${label} references a prohibited map or imagery source.`,
    );
  }
  return value;
}

function knownHttpsUrl(value, label) {
  boundedText(value, label, 512);
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("invalid_building_observation", `${label} must be an absolute URL.`);
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    PROHIBITED_SOURCE_PATTERN.test(url.hostname)
  ) {
    fail(
      "restricted_building_observation_source",
      `${label} is not an approved HTTPS source.`,
    );
  }
  return url.href;
}

function rgb(value, label) {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some(
      (channel) =>
        !Number.isSafeInteger(channel) || channel < 0 || channel > 255,
    )
  ) {
    fail(
      "invalid_building_observation",
      `${label} must contain three RGB byte values.`,
    );
  }
}

function defineDescriptor(value, imageSha256) {
  exactObject(
    value,
    [
      "schemaVersion",
      "kind",
      "sourceImageSha256",
      "palette",
      "facade",
      "analysis",
      "descriptorSha256",
    ],
    "Building observation descriptor",
  );
  if (
    value.schemaVersion !== 1 ||
    value.kind !== "generic-facade-visual-cues" ||
    value.sourceImageSha256 !== imageSha256
  ) {
    fail(
      "invalid_building_observation",
      "The visual descriptor is not bound to the source image.",
    );
  }
  exactObject(
    value.palette,
    ["facade", "accent", "openings"],
    "Descriptor palette",
  );
  rgb(value.palette.facade, "Facade colour");
  rgb(value.palette.accent, "Accent colour");
  rgb(value.palette.openings, "Opening colour");
  exactObject(
    value.facade,
    ["verticalRhythm", "horizontalRhythm", "openingRatio"],
    "Descriptor facade cues",
  );
  for (const key of ["verticalRhythm", "horizontalRhythm", "openingRatio"]) {
    if (
      !Number.isFinite(value.facade[key]) ||
      value.facade[key] < 0 ||
      value.facade[key] > 1
    ) {
      fail(
        "invalid_building_observation",
        "Facade cues must be normalized finite values.",
      );
    }
  }
  exactObject(
    value.analysis,
    [
      "id",
      "version",
      "sampledPixels",
      "sourceWidth",
      "sourceHeight",
      "reconstructsSourcePixels",
      "detectsGeometry",
      "detectsBusinesses",
    ],
    "Descriptor analysis",
  );
  if (
    value.analysis.id !== "vincity-muted-street-image-cues" ||
    value.analysis.version !== "1.0.0" ||
    !Number.isSafeInteger(value.analysis.sampledPixels) ||
    value.analysis.sampledPixels < 64 ||
    !Number.isSafeInteger(value.analysis.sourceWidth) ||
    !Number.isSafeInteger(value.analysis.sourceHeight) ||
    value.analysis.reconstructsSourcePixels !== false ||
    value.analysis.detectsGeometry !== false ||
    value.analysis.detectsBusinesses !== false
  ) {
    fail(
      "invalid_building_observation",
      "The descriptor must remain non-reconstructive.",
    );
  }
  const { descriptorSha256, ...unsigned } = value;
  if (
    !SHA256_PATTERN.test(descriptorSha256) ||
    sha256(Buffer.from(stableJson(unsigned), "utf8")) !== descriptorSha256
  ) {
    fail(
      "building_observation_descriptor_mismatch",
      "The visual descriptor digest is invalid.",
    );
  }
}

/** Validate a source- and target-bound descriptor admitted only for quarantine. */
export function defineLicensedBuildingObservation(input) {
  const observation = cloneJson(input, "licensed building observation");
  exactObject(observation, OBSERVATION_KEYS, "Licensed building observation");
  if (observation.schemaVersion !== 1) {
    fail(
      "unsupported_building_observation",
      "Building observations must use schema version 1.",
    );
  }
  assertIdentifier(observation.observationId, "building observation id");
  assertIdentifier(
    observation.worldReleaseId,
    "building observation world release id",
  );
  assertIdentifier(observation.packId, "building observation pack id");
  assertIdentifier(observation.featureId, "building observation feature id");
  if (!SHA256_PATTERN.test(observation.canonicalConstraintSha256)) {
    fail(
      "invalid_building_observation",
      "Building observations require a canonical constraint digest.",
    );
  }

  exactObject(observation.source, SOURCE_KEYS, "Building observation source");
  assertIdentifier(
    observation.source.sourceRegistryId,
    "street imagery source registry id",
  );
  if (!PROVIDERS.has(observation.source.providerId)) {
    fail(
      "unsupported_building_observation_source",
      "The street imagery provider is unsupported.",
    );
  }
  boundedText(observation.source.itemId, "Street imagery item id", 128);
  const capturedAtMs = Date.parse(observation.source.capturedAt);
  const observedAtMs = Date.parse(observation.source.observedAt);
  if (
    !UTC_TIMESTAMP_PATTERN.test(observation.source.capturedAt) ||
    !UTC_TIMESTAMP_PATTERN.test(observation.source.observedAt) ||
    !Number.isFinite(capturedAtMs) ||
    !Number.isFinite(observedAtMs) ||
    capturedAtMs > observedAtMs
  ) {
    fail(
      "invalid_building_observation",
      "Street imagery requires ordered capture and acquisition timestamps.",
    );
  }
  const expectedLicenseUrl = LICENSES.get(observation.source.licenseId);
  if (
    !expectedLicenseUrl ||
    observation.source.licenseUrl !== expectedLicenseUrl
  ) {
    fail(
      "unapproved_building_observation_license",
      "The exact imagery licence has not been admitted.",
    );
  }
  knownHttpsUrl(observation.source.licenseUrl, "Street imagery licence URL");
  knownHttpsUrl(observation.source.termsUrl, "Street imagery terms URL");
  boundedText(
    observation.source.attribution,
    "Street imagery attribution",
    256,
  );
  if (
    observation.source.providerId === "kartaview" &&
    (observation.source.sourceRegistryId !== "kartaview-street-imagery" ||
      observation.source.termsUrl !== "https://kartaview.org/terms" ||
      observation.source.attribution !== "© Grab and KartaView Contributors")
  ) {
    fail(
      "unsupported_building_observation_source",
      "The KartaView source record does not match its reviewed registry policy.",
    );
  }

  exactObject(observation.image, IMAGE_KEYS, "Building observation image");
  if (
    observation.image.mediaType !== "image/jpeg" ||
    !SHA256_PATTERN.test(observation.image.sha256) ||
    !Number.isSafeInteger(observation.image.bytes) ||
    observation.image.bytes < 4 ||
    observation.image.bytes > 8 * 1024 * 1024
  ) {
    fail(
      "invalid_building_observation",
      "Building observation image metadata is invalid.",
    );
  }
  defineDescriptor(observation.descriptor, observation.image.sha256);

  exactObject(
    observation.permissions,
    PERMISSION_KEYS,
    "Building observation permissions",
  );
  if (PERMISSION_KEYS.some((key) => observation.permissions[key] !== true)) {
    fail(
      "unapproved_building_observation_permissions",
      "Street imagery must permit modification, commercial, offline, redistribution, and generator use.",
    );
  }
  exactObject(
    observation.privacy,
    PRIVACY_KEYS,
    "Building observation privacy record",
  );
  if (
    typeof observation.privacy.providerBlurred !== "boolean" ||
    observation.privacy.faces !== "review" ||
    observation.privacy.licensePlates !== "review" ||
    observation.privacy.sensitiveDetails !== "review"
  ) {
    fail(
      "invalid_building_observation_privacy",
      "Image-derived candidates must keep personal and sensitive-content gates at review.",
    );
  }
  exactObject(observation.review, REVIEW_KEYS, "Building observation review");
  const reviewedAtMs = Date.parse(observation.review.reviewedAt);
  if (
    observation.review.status !== "admitted-for-quarantine" ||
    !UTC_TIMESTAMP_PATTERN.test(observation.review.reviewedAt) ||
    !Number.isFinite(reviewedAtMs) ||
    observedAtMs > reviewedAtMs
  ) {
    fail(
      "unapproved_building_observation",
      "Building observations require a dated quarantine-only admission.",
    );
  }
  boundedText(
    observation.review.reviewerId,
    "Building observation reviewer id",
    128,
  );
  return deepFreeze(observation);
}

export function licensedBuildingObservationSha256(input) {
  return sha256(
    Buffer.from(stableJson(defineLicensedBuildingObservation(input)), "utf8"),
  );
}
