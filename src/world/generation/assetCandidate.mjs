// @ts-check

import {
  EngineContractError,
  assertIdentifier,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const ZERO_SHA256 = "0".repeat(64);
const GENERIC_ASSET_KIND_PATTERN = /^generic-[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const GENERATOR_KINDS = new Set(["ai", "procedural"]);
const RIGHTS_BASES = new Set(["licensed", "owned", "synthetic"]);
const OUTPUT_MEDIA_TYPES = new Set([
  "image/ktx2",
  "image/png",
  "image/webp",
  "model/gltf-binary",
]);
const REVIEW_STATUSES = new Set(["pending", "approved", "rejected"]);
const VALIDATION_RESULTS = new Set(["pass", "review", "fail"]);
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const UNKNOWN_METADATA_PATTERN = /^(?:latest|n\/?a|none|unknown|unspecified)$/i;
const RESTRICTED_INPUT_PATTERN =
  /(?:google|street[- ]?view|unknown[- ]?rights)/i;
const PROHIBITED_BRIEF_PATTERNS = [
  /\b(?:branded|brand-specific|logo-bearing)\b/i,
  /\b(?:copy|recreation|replica|reproduction)\s+of\b/i,
  /\b(?:exact|identical|one-to-one|1:1)\s+(?:copy|recreation|replica|reproduction)\b/i,
  /\b(?:copy|include|reproduce|show|use)\s+(?:a\s+|an\s+|the\s+)?(?:logo|trade\s+dress|trademark)\b/i,
  /\bmatch\b.{0,80}\bexactly\b/i,
];

const REQUEST_KEYS = Object.freeze([
  "schemaVersion",
  "requestId",
  "envelope",
  "assetKind",
  "brief",
  "contentPolicy",
  "inputRights",
]);
const ENVELOPE_KEYS = Object.freeze([
  "crs",
  "minEastingM",
  "minNorthingM",
  "minElevationM",
  "maxEastingM",
  "maxNorthingM",
  "maxElevationM",
]);
const CONTENT_POLICY_KEYS = Object.freeze([
  "generic",
  "branded",
  "exactReplica",
]);
const INPUT_RIGHTS_KEYS = Object.freeze([
  "inputId",
  "sha256",
  "rightsBasis",
  "licenseId",
  "rightsReviewed",
  "generatorUseAllowed",
]);
const CANDIDATE_KEYS = Object.freeze([
  "schemaVersion",
  "candidateId",
  "requestId",
  "generator",
  "promptOrRecipeSha256",
  "inputRights",
  "outputLicense",
  "seed",
  "artifact",
  "validation",
  "approval",
]);
const GENERATOR_KEYS = Object.freeze([
  "kind",
  "providerId",
  "modelId",
  "version",
]);
const OUTPUT_LICENSE_KEYS = Object.freeze([
  "id",
  "rightsReviewed",
  "commercialUse",
  "modify",
  "redistribute",
  "offlineCache",
]);
const ARTIFACT_KEYS = Object.freeze(["mediaType", "sha256", "bytes", "bounds"]);
const VALIDATION_KEYS = Object.freeze([
  "geometry",
  "performance",
  "similarity",
  "privacy",
  "fileSafety",
]);
const APPROVAL_KEYS = Object.freeze([
  "status",
  "reviewerId",
  "reviewedAt",
  "approvedSha256",
  "notes",
]);

/**
 * @typedef {object} AssetEnvelope
 * @property {"EPSG:32649"} crs
 * @property {number} minEastingM
 * @property {number} minNorthingM
 * @property {number} minElevationM
 * @property {number} maxEastingM
 * @property {number} maxNorthingM
 * @property {number} maxElevationM
 */

/**
 * @typedef {object} InputRights
 * @property {string} inputId
 * @property {string} sha256
 * @property {"licensed" | "owned" | "synthetic"} rightsBasis
 * @property {string} licenseId
 * @property {true} rightsReviewed
 * @property {true} generatorUseAllowed
 */

/**
 * @typedef {object} AssetGenerationRequest
 * @property {1} schemaVersion
 * @property {string} requestId
 * @property {AssetEnvelope} envelope
 * @property {string} assetKind
 * @property {string} brief
 * @property {{generic: true, branded: false, exactReplica: false}} contentPolicy
 * @property {InputRights[]} inputRights
 */

/**
 * @typedef {object} AssetCandidate
 * @property {1} schemaVersion
 * @property {string} candidateId
 * @property {string} requestId
 * @property {{kind: "ai" | "procedural", providerId: string, modelId: string | null, version: string}} generator
 * @property {string} promptOrRecipeSha256
 * @property {InputRights[]} inputRights
 * @property {{id: string, rightsReviewed: true, commercialUse: true, modify: true, redistribute: true, offlineCache: true}} outputLicense
 * @property {string} seed
 * @property {{mediaType: string, sha256: string, bytes: number, bounds: AssetEnvelope}} artifact
 * @property {{geometry: string, performance: string, similarity: string, privacy: string, fileSafety: string}} validation
 * @property {{status: string, reviewerId: string | null, reviewedAt: string | null, approvedSha256: string | null, notes: string | null}} approval
 */

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function assertExactObject(value, expectedKeys, code, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(code, `${label} must be an object with an exact JSON shape.`);
  }
  const actualKeys = Object.keys(value).sort();
  const sortedExpectedKeys = [...expectedKeys].sort();
  if (
    actualKeys.length !== sortedExpectedKeys.length ||
    actualKeys.some((key, index) => key !== sortedExpectedKeys[index])
  ) {
    fail(code, `${label} must contain only its documented fields.`);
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

function assertKnownText(value, code, label, maximum = 128) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    value.length === 0 ||
    value.length > maximum ||
    value.normalize("NFC") !== value ||
    UNKNOWN_METADATA_PATTERN.test(value)
  ) {
    fail(code, `${label} must be explicit, bounded, trimmed NFC text.`);
  }
}

function validateEnvelope(envelope, label) {
  assertExactObject(envelope, ENVELOPE_KEYS, "invalid_asset_envelope", label);
  if (envelope.crs !== "EPSG:32649") {
    fail("invalid_asset_envelope", `${label} must explicitly use EPSG:32649.`);
  }
  for (const key of ENVELOPE_KEYS.slice(1)) {
    if (typeof envelope[key] !== "number" || !Number.isFinite(envelope[key])) {
      fail(
        "invalid_asset_envelope",
        `${label}.${key} must be a finite number.`,
      );
    }
  }
  if (
    envelope.minEastingM >= envelope.maxEastingM ||
    envelope.minNorthingM >= envelope.maxNorthingM ||
    envelope.minElevationM >= envelope.maxElevationM
  ) {
    fail(
      "invalid_asset_envelope",
      `${label} minimum coordinates must be less than maximum coordinates.`,
    );
  }
}

function validateInputRights(inputRights) {
  if (!Array.isArray(inputRights) || inputRights.length === 0) {
    fail(
      "invalid_input_rights",
      "At least one reviewed input-rights record is required.",
    );
  }
  const ids = new Set();
  const hashes = new Set();
  for (const rights of inputRights) {
    assertExactObject(
      rights,
      INPUT_RIGHTS_KEYS,
      "invalid_input_rights",
      "Input-rights record",
    );
    assertIdentifier(rights.inputId, "Foundry input id");
    assertSha256(
      rights.sha256,
      "invalid_input_digest",
      `Input ${rights.inputId} hash`,
    );
    if (!RIGHTS_BASES.has(rights.rightsBasis)) {
      fail(
        "invalid_input_rights",
        `Input ${rights.inputId} must have owned, licensed, or synthetic rights.`,
      );
    }
    assertKnownText(
      rights.licenseId,
      "invalid_input_rights",
      `Input ${rights.inputId} licence id`,
    );
    if (
      RESTRICTED_INPUT_PATTERN.test(`${rights.inputId} ${rights.licenseId}`) ||
      rights.rightsReviewed !== true ||
      rights.generatorUseAllowed !== true
    ) {
      fail(
        "unreviewed_input_rights",
        `Input ${rights.inputId} is restricted or has not passed generator-rights review.`,
      );
    }
    if (ids.has(rights.inputId) || hashes.has(rights.sha256)) {
      fail(
        "duplicate_input_rights",
        "Input-rights identifiers and hashes must be unique.",
      );
    }
    ids.add(rights.inputId);
    hashes.add(rights.sha256);
  }
}

function inputRightsMatch(candidateRights, requestRights) {
  return (
    candidateRights.length === requestRights.length &&
    candidateRights.every((rights, index) =>
      INPUT_RIGHTS_KEYS.every(
        (key) => rights[key] === requestRights[index][key],
      ),
    )
  );
}

function isUtcTimestamp(value) {
  return (
    typeof value === "string" &&
    UTC_TIMESTAMP_PATTERN.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function boundsAreContained(inner, outer) {
  return (
    inner.minEastingM >= outer.minEastingM &&
    inner.maxEastingM <= outer.maxEastingM &&
    inner.minNorthingM >= outer.minNorthingM &&
    inner.maxNorthingM <= outer.maxNorthingM &&
    inner.minElevationM >= outer.minElevationM &&
    inner.maxElevationM <= outer.maxElevationM
  );
}

/**
 * Validate, clone, and deeply freeze a provider-neutral Foundry request.
 * The request consumes a canonical envelope; it cannot author geography.
 *
 * @param {unknown} input
 * @returns {Readonly<AssetGenerationRequest>}
 */
export function defineAssetGenerationRequest(input) {
  const request = cloneJson(input, "asset generation request");
  assertExactObject(
    request,
    REQUEST_KEYS,
    "invalid_asset_generation_request",
    "Asset generation request",
  );
  if (request.schemaVersion !== 1) {
    fail(
      "unsupported_asset_generation_schema",
      "Asset generation requests must use schema version 1.",
    );
  }
  assertIdentifier(request.requestId, "asset generation request id");
  validateEnvelope(request.envelope, "Asset generation request envelope");
  if (
    typeof request.assetKind !== "string" ||
    !GENERIC_ASSET_KIND_PATTERN.test(request.assetKind)
  ) {
    fail(
      "non_generic_asset_request",
      "Asset kind must be an explicit generic-* identifier.",
    );
  }
  assertKnownText(request.brief, "invalid_asset_brief", "Asset brief", 1_000);
  if (request.brief.length < 12) {
    fail("invalid_asset_brief", "Asset brief must contain useful detail.");
  }
  assertExactObject(
    request.contentPolicy,
    CONTENT_POLICY_KEYS,
    "invalid_content_policy",
    "Asset content policy",
  );
  if (
    request.contentPolicy.generic !== true ||
    request.contentPolicy.branded !== false ||
    request.contentPolicy.exactReplica !== false ||
    PROHIBITED_BRIEF_PATTERNS.some((pattern) => pattern.test(request.brief))
  ) {
    fail(
      "prohibited_asset_request",
      "Only generic, unbranded, non-replica asset requests are permitted.",
    );
  }
  validateInputRights(request.inputRights);
  return deepFreeze(request);
}

/**
 * Validate, clone, and deeply freeze a Foundry candidate against its request.
 * This records no model call and grants no release authority.
 *
 * @param {unknown} input
 * @param {unknown} requestInput
 * @returns {Readonly<AssetCandidate>}
 */
export function defineAssetCandidate(input, requestInput) {
  const request = defineAssetGenerationRequest(requestInput);
  const candidate = cloneJson(input, "asset candidate");
  assertExactObject(
    candidate,
    CANDIDATE_KEYS,
    "invalid_asset_candidate",
    "Asset candidate",
  );
  if (candidate.schemaVersion !== 1) {
    fail(
      "unsupported_asset_candidate_schema",
      "Asset candidates must use schema version 1.",
    );
  }
  assertIdentifier(candidate.candidateId, "asset candidate id");
  if (candidate.requestId !== request.requestId) {
    fail(
      "candidate_request_mismatch",
      "Asset candidate requestId must match its validated request.",
    );
  }

  assertExactObject(
    candidate.generator,
    GENERATOR_KEYS,
    "invalid_generator_metadata",
    "Asset candidate generator",
  );
  if (!GENERATOR_KINDS.has(candidate.generator.kind)) {
    fail(
      "invalid_generator_metadata",
      "Generator kind must be ai or procedural.",
    );
  }
  assertKnownText(
    candidate.generator.providerId,
    "invalid_generator_metadata",
    "Generator provider id",
  );
  if (candidate.generator.kind === "ai") {
    assertKnownText(
      candidate.generator.modelId,
      "invalid_generator_metadata",
      "Generator model id",
    );
  } else if (candidate.generator.modelId !== null) {
    fail(
      "invalid_generator_metadata",
      "Procedural generators must record modelId as null.",
    );
  }
  assertKnownText(
    candidate.generator.version,
    "invalid_generator_metadata",
    "Generator immutable version",
  );
  assertSha256(
    candidate.promptOrRecipeSha256,
    "invalid_recipe_hash",
    "Prompt or recipe hash",
  );
  assertKnownText(candidate.seed, "invalid_generation_seed", "Generation seed");

  validateInputRights(candidate.inputRights);
  if (!inputRightsMatch(candidate.inputRights, request.inputRights)) {
    fail(
      "candidate_input_rights_mismatch",
      "Candidate input rights must exactly match the validated request.",
    );
  }

  assertExactObject(
    candidate.outputLicense,
    OUTPUT_LICENSE_KEYS,
    "invalid_output_license",
    "Candidate output licence",
  );
  assertKnownText(
    candidate.outputLicense.id,
    "invalid_output_license",
    "Candidate output licence id",
  );
  if (
    candidate.outputLicense.rightsReviewed !== true ||
    candidate.outputLicense.commercialUse !== true ||
    candidate.outputLicense.modify !== true ||
    candidate.outputLicense.redistribute !== true ||
    candidate.outputLicense.offlineCache !== true
  ) {
    fail(
      "invalid_output_license",
      "Candidate output licence must be reviewed for all intended game uses.",
    );
  }

  assertExactObject(
    candidate.artifact,
    ARTIFACT_KEYS,
    "invalid_candidate_artifact",
    "Candidate artifact",
  );
  if (!OUTPUT_MEDIA_TYPES.has(candidate.artifact.mediaType)) {
    fail(
      "unsupported_output_media_type",
      "Candidate artifact media type is not an approved static format.",
    );
  }
  assertSha256(
    candidate.artifact.sha256,
    "invalid_artifact_hash",
    "Candidate artifact hash",
  );
  if (
    !Number.isSafeInteger(candidate.artifact.bytes) ||
    candidate.artifact.bytes <= 0 ||
    candidate.artifact.bytes > MAX_OUTPUT_BYTES
  ) {
    fail(
      "invalid_candidate_artifact",
      "Candidate artifact must be a positive integer no larger than 64 MiB.",
    );
  }
  validateEnvelope(candidate.artifact.bounds, "Candidate artifact bounds");
  if (!boundsAreContained(candidate.artifact.bounds, request.envelope)) {
    fail(
      "candidate_outside_request_envelope",
      "Candidate artifact bounds must remain inside the request envelope.",
    );
  }

  assertExactObject(
    candidate.validation,
    VALIDATION_KEYS,
    "invalid_candidate_validation",
    "Candidate validation report",
  );
  for (const [gate, result] of Object.entries(candidate.validation)) {
    if (!VALIDATION_RESULTS.has(result)) {
      fail(
        "invalid_candidate_validation",
        `Candidate validation gate ${gate} has an unknown result.`,
      );
    }
  }

  assertExactObject(
    candidate.approval,
    APPROVAL_KEYS,
    "invalid_candidate_approval",
    "Candidate approval",
  );
  if (!REVIEW_STATUSES.has(candidate.approval.status)) {
    fail(
      "invalid_candidate_approval",
      "Candidate approval status must be pending, approved, or rejected.",
    );
  }
  if (candidate.approval.notes !== null) {
    assertKnownText(
      candidate.approval.notes,
      "invalid_candidate_approval",
      "Candidate approval notes",
      2_000,
    );
  }

  if (candidate.approval.status === "pending") {
    if (
      candidate.approval.reviewerId !== null ||
      candidate.approval.reviewedAt !== null ||
      candidate.approval.approvedSha256 !== null
    ) {
      fail(
        "invalid_candidate_approval",
        "Pending candidates cannot claim a completed approval.",
      );
    }
  } else if (candidate.approval.status === "approved") {
    if (
      typeof candidate.approval.reviewerId !== "string" ||
      UNKNOWN_METADATA_PATTERN.test(candidate.approval.reviewerId) ||
      candidate.approval.reviewerId !== candidate.approval.reviewerId.trim() ||
      candidate.approval.reviewerId.length === 0 ||
      candidate.approval.reviewerId.length > 128 ||
      !isUtcTimestamp(candidate.approval.reviewedAt)
    ) {
      fail(
        "missing_human_approval",
        "Approved candidates require named human curator identity and UTC review time.",
      );
    }
    assertSha256(
      candidate.approval.approvedSha256,
      "invalid_approved_hash",
      "Approved candidate hash",
    );
    if (candidate.approval.approvedSha256 !== candidate.artifact.sha256) {
      fail(
        "invalid_approved_hash",
        "Approval must bind the exact candidate artifact hash.",
      );
    }
    if (
      candidate.validation.geometry !== "pass" ||
      candidate.validation.performance !== "pass" ||
      candidate.validation.fileSafety !== "pass" ||
      Object.values(candidate.validation).includes("fail")
    ) {
      fail(
        "failed_candidate_validation",
        "Approved candidates cannot have failed required automated gates.",
      );
    }
  } else {
    if (
      !candidate.approval.notes ||
      candidate.approval.approvedSha256 !== null
    ) {
      fail(
        "invalid_candidate_approval",
        "Rejected candidates require notes and cannot carry an approved hash.",
      );
    }
    const hasReviewer = candidate.approval.reviewerId !== null;
    const hasReviewTime = candidate.approval.reviewedAt !== null;
    if (
      hasReviewer !== hasReviewTime ||
      (hasReviewer &&
        (typeof candidate.approval.reviewerId !== "string" ||
          candidate.approval.reviewerId !==
            candidate.approval.reviewerId.trim() ||
          candidate.approval.reviewerId.length === 0 ||
          candidate.approval.reviewerId.length > 128 ||
          UNKNOWN_METADATA_PATTERN.test(candidate.approval.reviewerId) ||
          !isUtcTimestamp(candidate.approval.reviewedAt)))
    ) {
      fail(
        "invalid_candidate_approval",
        "A human rejection must record both reviewer identity and UTC review time.",
      );
    }
  }

  return deepFreeze(candidate);
}
