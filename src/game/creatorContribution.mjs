// @ts-check

import { cloneJson, deepFreeze } from "../engine/contracts.mjs";

export const CREATOR_CONTRIBUTION_SCHEMA_VERSION = 1;
export const CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export const CREATOR_ASSET_KINDS = Object.freeze([
  "building",
  "avatar",
  "pet",
  "animal",
  "tree",
]);
export const CREATOR_STYLES = Object.freeze(["original", "modern", "retro"]);
export const CREATOR_SOURCE_KINDS = Object.freeze([
  "building-exterior",
  "selfie",
  "authorized-adult-portrait",
  "animal-photo",
  "tree-photo",
]);
export const CREATOR_IMAGE_MEDIA_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
export const CREATOR_CONTRIBUTION_STATUSES = Object.freeze([
  "awaiting-upload",
  "queued",
  "generating",
  "needs-review",
  "failed",
]);

const CONTRIBUTION_ID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const FEATURE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const UNSAFE_PUBLIC_TEXT_PATTERN =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

const CREATE_KEYS = Object.freeze([
  "schemaVersion",
  "assetKind",
  "target",
  "customization",
  "attribution",
  "contentPolicy",
  "rights",
]);
const TARGET_KEYS = Object.freeze(["worldReleaseId", "featureId"]);
const CUSTOMIZATION_KEYS = Object.freeze(["style", "palette"]);
const PALETTE_KEYS = Object.freeze(["primary", "secondary", "accent"]);
const ATTRIBUTION_KEYS = Object.freeze(["publicCredit", "displayName"]);
const CONTENT_POLICY_KEYS = Object.freeze([
  "genericInterpretation",
  "exactReplica",
  "brandedMarks",
]);
const RIGHTS_KEYS = Object.freeze([
  "sourceKind",
  "rightsBasis",
  "depictedPerson",
  "adultSubjectConsent",
  "noMinorsDepicted",
  "noOtherRecognizablePeople",
  "capturedFromPublicPlace",
  "uploaderOwnsOrControlsPhoto",
  "generatorUseAllowed",
  "projectUseAllowed",
  "noPropertyOwnershipClaim",
]);
const SOURCE_IMAGE_KEYS = Object.freeze(["mediaType", "bytes", "sha256"]);
const CANDIDATE_KEYS = Object.freeze([
  "schemaVersion",
  "candidateId",
  "candidateType",
  "generator",
  "sourceImageSha256",
  "promptOrRecipeSha256",
  "plan",
  "validation",
  "review",
  "publication",
]);
const GENERATOR_KEYS = Object.freeze([
  "kind",
  "providerId",
  "modelId",
  "version",
]);
const PLAN_KEYS = Object.freeze(["mediaType", "sha256", "bytes"]);
const VALIDATION_KEYS = Object.freeze([
  "canonicalGeography",
  "fileSafety",
  "geometry",
  "performance",
  "privacy",
  "rights",
  "similarity",
]);
const REVIEW_KEYS = Object.freeze([
  "status",
  "reviewerId",
  "reviewedAt",
  "approvedSha256",
]);
const PUBLICATION_KEYS = Object.freeze(["status", "worldReleaseId"]);

/**
 * Machine-readable authority for the contribution-create wire format. Runtime
 * validation below enforces the same exact shape plus cross-field rules.
 */
export const CREATOR_CONTRIBUTION_CREATE_SCHEMA = deepFreeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://vincity.example/schemas/creator-contribution-create-v1.json",
  type: "object",
  additionalProperties: false,
  required: CREATE_KEYS,
  properties: {
    schemaVersion: { const: CREATOR_CONTRIBUTION_SCHEMA_VERSION },
    assetKind: { enum: CREATOR_ASSET_KINDS },
    target: {
      type: "object",
      additionalProperties: false,
      required: TARGET_KEYS,
      properties: {
        worldReleaseId: {
          type: ["string", "null"],
          minLength: 1,
          maxLength: 160,
          pattern: FEATURE_ID_PATTERN.source,
        },
        featureId: {
          type: ["string", "null"],
          minLength: 1,
          maxLength: 160,
          pattern: FEATURE_ID_PATTERN.source,
        },
      },
    },
    customization: {
      type: "object",
      additionalProperties: false,
      required: CUSTOMIZATION_KEYS,
      properties: {
        style: { enum: CREATOR_STYLES },
        palette: {
          type: "object",
          additionalProperties: false,
          required: PALETTE_KEYS,
          properties: Object.fromEntries(
            PALETTE_KEYS.map((key) => [
              key,
              { type: "string", pattern: COLOR_PATTERN.source },
            ]),
          ),
        },
      },
    },
    attribution: {
      type: "object",
      additionalProperties: false,
      required: ATTRIBUTION_KEYS,
      properties: {
        publicCredit: { type: "boolean" },
        displayName: { type: ["string", "null"], minLength: 1, maxLength: 64 },
      },
    },
    contentPolicy: {
      type: "object",
      additionalProperties: false,
      required: CONTENT_POLICY_KEYS,
      properties: {
        genericInterpretation: { const: true },
        exactReplica: { const: false },
        brandedMarks: { const: false },
      },
    },
    rights: {
      type: "object",
      additionalProperties: false,
      required: RIGHTS_KEYS,
      properties: {
        sourceKind: { enum: CREATOR_SOURCE_KINDS },
        rightsBasis: { enum: ["uploader-owned", "authorized"] },
        depictedPerson: { enum: ["none", "self", "consenting-adult"] },
        adultSubjectConsent: { type: "boolean" },
        noMinorsDepicted: { const: true },
        noOtherRecognizablePeople: { const: true },
        capturedFromPublicPlace: { type: "boolean" },
        uploaderOwnsOrControlsPhoto: { const: true },
        generatorUseAllowed: { const: true },
        projectUseAllowed: { const: true },
        noPropertyOwnershipClaim: { const: true },
      },
    },
  },
});

export const CREATOR_CONTRIBUTION_SUBMIT_SCHEMA = deepFreeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://vincity.example/schemas/creator-contribution-submit-v1.json",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion"],
  properties: {
    schemaVersion: { const: CREATOR_CONTRIBUTION_SCHEMA_VERSION },
  },
});

/** Exact public status representation returned by the core API. */
export const CREATOR_CONTRIBUTION_RECORD_SCHEMA = deepFreeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://vincity.example/schemas/creator-contribution-record-v1.json",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "contributionId",
    "assetKind",
    "target",
    "customization",
    "attribution",
    "contentPolicy",
    "rights",
    "status",
    "sourceImage",
    "candidate",
    "failure",
    "createdAt",
    "updatedAt",
  ],
  properties: {
    schemaVersion: { const: CREATOR_CONTRIBUTION_SCHEMA_VERSION },
    contributionId: {
      type: "string",
      pattern: CONTRIBUTION_ID_PATTERN.source,
    },
    assetKind: CREATOR_CONTRIBUTION_CREATE_SCHEMA.properties.assetKind,
    target: CREATOR_CONTRIBUTION_CREATE_SCHEMA.properties.target,
    customization: CREATOR_CONTRIBUTION_CREATE_SCHEMA.properties.customization,
    attribution: CREATOR_CONTRIBUTION_CREATE_SCHEMA.properties.attribution,
    contentPolicy: CREATOR_CONTRIBUTION_CREATE_SCHEMA.properties.contentPolicy,
    rights: CREATOR_CONTRIBUTION_CREATE_SCHEMA.properties.rights,
    status: { enum: CREATOR_CONTRIBUTION_STATUSES },
    sourceImage: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: SOURCE_IMAGE_KEYS,
          properties: {
            mediaType: { enum: CREATOR_IMAGE_MEDIA_TYPES },
            bytes: {
              type: "integer",
              minimum: 1,
              maximum: CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES,
            },
            sha256: { type: "string", pattern: SHA256_PATTERN.source },
          },
        },
      ],
    },
    candidate: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: CANDIDATE_KEYS,
          properties: {
            schemaVersion: { const: CREATOR_CONTRIBUTION_SCHEMA_VERSION },
            candidateId: {
              type: "string",
              pattern: CONTRIBUTION_ID_PATTERN.source,
            },
            candidateType: { const: "mock-generation-plan" },
            generator: {
              type: "object",
              additionalProperties: false,
              required: GENERATOR_KEYS,
              properties: {
                kind: { const: "procedural" },
                providerId: {
                  type: "string",
                  pattern: FEATURE_ID_PATTERN.source,
                },
                modelId: { type: "null" },
                version: {
                  type: "string",
                  pattern: "^\\d+\\.\\d+\\.\\d+$",
                },
              },
            },
            sourceImageSha256: {
              type: "string",
              pattern: SHA256_PATTERN.source,
            },
            promptOrRecipeSha256: {
              type: "string",
              pattern: SHA256_PATTERN.source,
            },
            plan: {
              type: "object",
              additionalProperties: false,
              required: PLAN_KEYS,
              properties: {
                mediaType: {
                  const: "application/vnd.vincity.creator-plan+json",
                },
                sha256: { type: "string", pattern: SHA256_PATTERN.source },
                bytes: { type: "integer", minimum: 1, maximum: 65_536 },
              },
            },
            validation: {
              type: "object",
              additionalProperties: false,
              required: VALIDATION_KEYS,
              properties: {
                canonicalGeography: { const: "pass" },
                fileSafety: { const: "review" },
                geometry: { const: "review" },
                performance: { const: "review" },
                privacy: { const: "review" },
                rights: { const: "review" },
                similarity: { const: "review" },
              },
            },
            review: {
              type: "object",
              additionalProperties: false,
              required: REVIEW_KEYS,
              properties: {
                status: { const: "pending" },
                reviewerId: { type: "null" },
                reviewedAt: { type: "null" },
                approvedSha256: { type: "null" },
              },
            },
            publication: {
              type: "object",
              additionalProperties: false,
              required: PUBLICATION_KEYS,
              properties: {
                status: { const: "not-published" },
                worldReleaseId: { type: "null" },
              },
            },
          },
        },
      ],
    },
    failure: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["code"],
          properties: {
            code: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,63}$",
            },
          },
        },
      ],
    },
    createdAt: { type: "string", format: "date-time", maxLength: 32 },
    updatedAt: { type: "string", format: "date-time", maxLength: 32 },
  },
});

function exactObject(value, expectedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  );
}

function boundedIdentifier(value) {
  return typeof value === "string" && FEATURE_ID_PATTERN.test(value);
}

function validNullableTarget(target) {
  if (!exactObject(target, TARGET_KEYS)) return false;
  const worldIsNull = target.worldReleaseId === null;
  const featureIsNull = target.featureId === null;
  return (
    worldIsNull === featureIsNull &&
    (worldIsNull ||
      (boundedIdentifier(target.worldReleaseId) &&
        boundedIdentifier(target.featureId)))
  );
}

function validDisplayName(value) {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 64 &&
    value === value.trim() &&
    value === value.normalize("NFC") &&
    !UNSAFE_PUBLIC_TEXT_PATTERN.test(value)
  );
}

function validRightsForAsset(assetKind, rights) {
  if (!exactObject(rights, RIGHTS_KEYS)) return false;
  if (
    !CREATOR_SOURCE_KINDS.includes(rights.sourceKind) ||
    !["uploader-owned", "authorized"].includes(rights.rightsBasis) ||
    !["none", "self", "consenting-adult"].includes(rights.depictedPerson) ||
    typeof rights.adultSubjectConsent !== "boolean" ||
    typeof rights.capturedFromPublicPlace !== "boolean" ||
    rights.noMinorsDepicted !== true ||
    rights.noOtherRecognizablePeople !== true ||
    rights.uploaderOwnsOrControlsPhoto !== true ||
    rights.generatorUseAllowed !== true ||
    rights.projectUseAllowed !== true ||
    rights.noPropertyOwnershipClaim !== true
  ) {
    return false;
  }

  if (assetKind === "building") {
    return (
      rights.sourceKind === "building-exterior" &&
      rights.depictedPerson === "none" &&
      rights.adultSubjectConsent === false &&
      rights.capturedFromPublicPlace === true
    );
  }
  if (assetKind === "avatar") {
    const selfPortrait =
      rights.sourceKind === "selfie" &&
      rights.depictedPerson === "self" &&
      rights.rightsBasis === "uploader-owned";
    const authorizedAdult =
      rights.sourceKind === "authorized-adult-portrait" &&
      rights.depictedPerson === "consenting-adult" &&
      rights.rightsBasis === "authorized";
    return (selfPortrait || authorizedAdult) && rights.adultSubjectConsent;
  }
  if (assetKind === "pet" || assetKind === "animal") {
    return (
      rights.sourceKind === "animal-photo" &&
      rights.depictedPerson === "none" &&
      rights.adultSubjectConsent === false
    );
  }
  return (
    assetKind === "tree" &&
    rights.sourceKind === "tree-photo" &&
    rights.depictedPerson === "none" &&
    rights.adultSubjectConsent === false
  );
}

function failure(code, message) {
  return deepFreeze({ ok: false, error: { code, message } });
}

/**
 * Validates and canonicalizes untrusted contribution metadata. No factual
 * geography is accepted: target IDs can only reference an existing release
 * feature, while the generated content remains a generic interpretation.
 */
export function validateCreatorContributionCreate(input) {
  let value;
  try {
    value = cloneJson(input, "creator contribution request");
  } catch {
    return failure(
      "invalid_creator_contribution",
      "Contribution metadata must contain only finite JSON values.",
    );
  }
  if (
    !exactObject(value, CREATE_KEYS) ||
    value.schemaVersion !== CREATOR_CONTRIBUTION_SCHEMA_VERSION ||
    !CREATOR_ASSET_KINDS.includes(value.assetKind) ||
    !validNullableTarget(value.target) ||
    !exactObject(value.customization, CUSTOMIZATION_KEYS) ||
    !CREATOR_STYLES.includes(value.customization.style) ||
    !exactObject(value.customization.palette, PALETTE_KEYS) ||
    !PALETTE_KEYS.every((key) =>
      COLOR_PATTERN.test(value.customization.palette[key]),
    ) ||
    !exactObject(value.attribution, ATTRIBUTION_KEYS) ||
    typeof value.attribution.publicCredit !== "boolean" ||
    (value.attribution.publicCredit
      ? !validDisplayName(value.attribution.displayName)
      : value.attribution.displayName !== null) ||
    !exactObject(value.contentPolicy, CONTENT_POLICY_KEYS) ||
    value.contentPolicy.genericInterpretation !== true ||
    value.contentPolicy.exactReplica !== false ||
    value.contentPolicy.brandedMarks !== false ||
    !validRightsForAsset(value.assetKind, value.rights) ||
    (value.assetKind === "building" && value.target.featureId === null)
  ) {
    return failure(
      "invalid_creator_contribution",
      "Contribution metadata is invalid or does not satisfy the rights and consent policy.",
    );
  }

  value.customization.palette = Object.fromEntries(
    PALETTE_KEYS.map((key) => [
      key,
      value.customization.palette[key].toUpperCase(),
    ]),
  );
  return deepFreeze({ ok: true, value: deepFreeze(value) });
}

export function validateCreatorContributionSubmit(input) {
  let value;
  try {
    value = cloneJson(input, "creator contribution submit request");
  } catch {
    return failure(
      "invalid_creator_contribution_submit",
      "Submit request must contain only finite JSON values.",
    );
  }
  if (
    !exactObject(value, ["schemaVersion"]) ||
    value.schemaVersion !== CREATOR_CONTRIBUTION_SCHEMA_VERSION
  ) {
    return failure(
      "invalid_creator_contribution_submit",
      "Submit request must use the documented schema.",
    );
  }
  return deepFreeze({ ok: true, value: deepFreeze(value) });
}

export function isCreatorContributionId(value) {
  return typeof value === "string" && CONTRIBUTION_ID_PATTERN.test(value);
}

function isUtcTimestamp(value) {
  return (
    typeof value === "string" &&
    UTC_TIMESTAMP_PATTERN.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function validSourceImageMetadata(value) {
  return (
    exactObject(value, SOURCE_IMAGE_KEYS) &&
    CREATOR_IMAGE_MEDIA_TYPES.includes(value.mediaType) &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes > 0 &&
    value.bytes <= CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES &&
    typeof value.sha256 === "string" &&
    SHA256_PATTERN.test(value.sha256)
  );
}

function validCandidate(value, sourceImageSha256) {
  const reviewedGate = (result) => result === "review";
  return (
    exactObject(value, CANDIDATE_KEYS) &&
    value.schemaVersion === CREATOR_CONTRIBUTION_SCHEMA_VERSION &&
    isCreatorContributionId(value.candidateId) &&
    value.candidateType === "mock-generation-plan" &&
    exactObject(value.generator, GENERATOR_KEYS) &&
    value.generator.kind === "procedural" &&
    boundedIdentifier(value.generator.providerId) &&
    value.generator.modelId === null &&
    typeof value.generator.version === "string" &&
    /^\d+\.\d+\.\d+$/.test(value.generator.version) &&
    value.sourceImageSha256 === sourceImageSha256 &&
    SHA256_PATTERN.test(value.sourceImageSha256) &&
    typeof value.promptOrRecipeSha256 === "string" &&
    SHA256_PATTERN.test(value.promptOrRecipeSha256) &&
    exactObject(value.plan, PLAN_KEYS) &&
    value.plan.mediaType === "application/vnd.vincity.creator-plan+json" &&
    typeof value.plan.sha256 === "string" &&
    SHA256_PATTERN.test(value.plan.sha256) &&
    Number.isSafeInteger(value.plan.bytes) &&
    value.plan.bytes > 0 &&
    value.plan.bytes <= 64 * 1024 &&
    exactObject(value.validation, VALIDATION_KEYS) &&
    value.validation.canonicalGeography === "pass" &&
    VALIDATION_KEYS.filter((key) => key !== "canonicalGeography").every((key) =>
      reviewedGate(value.validation[key]),
    ) &&
    exactObject(value.review, REVIEW_KEYS) &&
    value.review.status === "pending" &&
    value.review.reviewerId === null &&
    value.review.reviewedAt === null &&
    value.review.approvedSha256 === null &&
    exactObject(value.publication, PUBLICATION_KEYS) &&
    value.publication.status === "not-published" &&
    value.publication.worldReleaseId === null
  );
}

function publicRequestFields(request) {
  return {
    assetKind: request.assetKind,
    target: { ...request.target },
    customization: {
      style: request.customization.style,
      palette: { ...request.customization.palette },
    },
    attribution: { ...request.attribution },
    contentPolicy: { ...request.contentPolicy },
    rights: { ...request.rights },
  };
}

export function createCreatorContributionState({
  contributionId,
  request,
  recordedAt,
}) {
  const validated = validateCreatorContributionCreate(request);
  if (
    !validated.ok ||
    !isCreatorContributionId(contributionId) ||
    !isUtcTimestamp(recordedAt)
  ) {
    return failure(
      "invalid_creator_contribution_state",
      "Contribution state inputs are invalid.",
    );
  }
  return deepFreeze({
    ok: true,
    state: deepFreeze({
      schemaVersion: CREATOR_CONTRIBUTION_SCHEMA_VERSION,
      contributionId,
      ...publicRequestFields(validated.value),
      status: "awaiting-upload",
      sourceImage: null,
      candidate: null,
      failure: null,
      createdAt: recordedAt,
      updatedAt: recordedAt,
    }),
  });
}

function transitionFailure(code, message) {
  return deepFreeze({ ok: false, error: { code, message } });
}

/**
 * Pure contribution state decision. Candidate generation and persistence stay
 * in server adapters; this state machine never publishes a world asset.
 */
export function decideCreatorContribution(state, command) {
  if (!state || !command || !isUtcTimestamp(command.recordedAt)) {
    return transitionFailure(
      "invalid_creator_contribution_command",
      "Contribution command is invalid.",
    );
  }
  if (command.type === "source-image-attached") {
    if (
      state.status !== "awaiting-upload" ||
      !validSourceImageMetadata(command.sourceImage)
    ) {
      return transitionFailure(
        "source_image_not_accepted",
        "Source image cannot be attached in the current state.",
      );
    }
    return deepFreeze({
      ok: true,
      events: [
        deepFreeze({
          type: "creator-source-image-attached",
          sourceImage: { ...command.sourceImage },
          recordedAt: command.recordedAt,
        }),
      ],
    });
  }
  if (command.type === "submit") {
    if (state.status !== "awaiting-upload") {
      if (["queued", "generating", "needs-review"].includes(state.status)) {
        return deepFreeze({ ok: true, events: [] });
      }
      return transitionFailure(
        "contribution_not_submittable",
        "Contribution cannot be submitted in the current state.",
      );
    }
    if (!state.sourceImage) {
      return transitionFailure(
        "source_image_required",
        "Attach a valid source image before submitting.",
      );
    }
    return deepFreeze({
      ok: true,
      events: [
        deepFreeze({
          type: "creator-contribution-queued",
          recordedAt: command.recordedAt,
        }),
      ],
    });
  }
  if (command.type === "start-generation") {
    if (state.status !== "queued") {
      return transitionFailure(
        "contribution_not_queued",
        "Only a queued contribution can start generation.",
      );
    }
    return deepFreeze({
      ok: true,
      events: [
        deepFreeze({
          type: "creator-generation-started",
          recordedAt: command.recordedAt,
        }),
      ],
    });
  }
  if (command.type === "complete-generation") {
    if (
      state.status !== "generating" ||
      !validCandidate(command.candidate, state.sourceImage?.sha256)
    ) {
      return transitionFailure(
        "invalid_creator_candidate",
        "Generated candidate metadata is invalid.",
      );
    }
    let candidate;
    try {
      candidate = cloneJson(command.candidate, "creator candidate");
    } catch {
      return transitionFailure(
        "invalid_creator_candidate",
        "Generated candidate metadata is invalid.",
      );
    }
    return deepFreeze({
      ok: true,
      events: [
        deepFreeze({
          type: "creator-generation-completed",
          candidate,
          recordedAt: command.recordedAt,
        }),
      ],
    });
  }
  if (command.type === "fail-generation") {
    if (
      !["queued", "generating"].includes(state.status) ||
      typeof command.code !== "string" ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(command.code)
    ) {
      return transitionFailure(
        "invalid_generation_failure",
        "Generation failure metadata is invalid.",
      );
    }
    return deepFreeze({
      ok: true,
      events: [
        deepFreeze({
          type: "creator-generation-failed",
          code: command.code,
          recordedAt: command.recordedAt,
        }),
      ],
    });
  }
  return transitionFailure(
    "unknown_creator_contribution_command",
    "Contribution command type is unknown.",
  );
}

export function evolveCreatorContribution(state, event) {
  if (event.type === "creator-source-image-attached") {
    return deepFreeze({
      ...state,
      sourceImage: { ...event.sourceImage },
      updatedAt: event.recordedAt,
    });
  }
  if (event.type === "creator-contribution-queued") {
    return deepFreeze({
      ...state,
      status: "queued",
      failure: null,
      updatedAt: event.recordedAt,
    });
  }
  if (event.type === "creator-generation-started") {
    return deepFreeze({
      ...state,
      status: "generating",
      updatedAt: event.recordedAt,
    });
  }
  if (event.type === "creator-generation-completed") {
    return deepFreeze({
      ...state,
      status: "needs-review",
      candidate: cloneJson(event.candidate, "creator candidate"),
      failure: null,
      updatedAt: event.recordedAt,
    });
  }
  if (event.type === "creator-generation-failed") {
    return deepFreeze({
      ...state,
      status: "failed",
      candidate: null,
      failure: { code: event.code },
      updatedAt: event.recordedAt,
    });
  }
  throw new TypeError("Unknown creator contribution event.");
}

export function applyCreatorContributionDecision(state, decision) {
  if (!decision.ok) return state;
  return decision.events.reduce(evolveCreatorContribution, state);
}
