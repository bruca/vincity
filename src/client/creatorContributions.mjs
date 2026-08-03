// @ts-check

import { deepFreeze } from "../engine/contracts.mjs";

const ASSET_KINDS = new Set(["building", "avatar", "pet", "animal", "tree"]);
const STYLES = new Set(["original", "modern", "retro"]);
const RIGHTS_BASES = new Set(["uploader-owned", "authorized"]);
const PORTRAIT_SUBJECTS = new Set(["self", "consenting-adult"]);
const IMAGE_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const STATUS_VALUES = new Set([
  "awaiting-upload",
  "queued",
  "generating",
  "needs-review",
  "failed",
]);
const HEX_COLOR_PATTERN = /^#[0-9A-F]{6}$/;
const CONTRIBUTION_ID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;
const MAX_SOURCE_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 2048;
const MAX_DISPLAY_NAME_LENGTH = 64;
const MAX_TARGET_ID_LENGTH = 160;
const TARGET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const DATABASE_NAME = "vincity-creator-contributions";
const DATABASE_VERSION = 1;
const DRAFT_STORE_NAME = "drafts";

export class CreatorContributionError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = "CreatorContributionError";
    this.code = code;
    this.fallbackAllowed = options.fallbackAllowed === true;
    this.remoteContributionId = options.remoteContributionId || null;
  }
}

function fail(code, message, options) {
  throw new CreatorContributionError(code, message, options);
}

function exactKeys(value, keys) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function normalizeIdentifier(value, label, nullable = false) {
  if (nullable && value === null) return null;
  const normalized = typeof value === "string" ? value.normalize("NFC") : value;
  if (
    typeof value !== "string" ||
    normalized.length === 0 ||
    normalized.length > MAX_TARGET_ID_LENGTH ||
    normalized !== normalized.trim() ||
    !TARGET_ID_PATTERN.test(normalized) ||
    CONTROL_CHARACTER_PATTERN.test(normalized)
  ) {
    fail("invalid_creator_target", `${label} is not a valid world identifier.`);
  }
  return normalized;
}

function normalizeTarget(value) {
  if (!exactKeys(value, ["worldReleaseId", "featureId"])) {
    fail(
      "invalid_creator_target",
      "A creator target must identify both the world release and feature, or neither.",
    );
  }
  const worldReleaseId = normalizeIdentifier(
    value.worldReleaseId,
    "World release ID",
    true,
  );
  const featureId = normalizeIdentifier(value.featureId, "Feature ID", true);
  if ((worldReleaseId === null) !== (featureId === null)) {
    fail(
      "invalid_creator_target",
      "A creator target must identify both the world release and feature, or neither.",
    );
  }
  return { worldReleaseId, featureId };
}

function normalizePalette(value) {
  if (!exactKeys(value, ["primary", "secondary", "accent"])) {
    fail(
      "invalid_creator_palette",
      "Choose a primary, secondary, and accent colour.",
    );
  }
  const normalized = {};
  for (const key of ["primary", "secondary", "accent"]) {
    const color =
      typeof value[key] === "string" ? value[key].toUpperCase() : value[key];
    if (!HEX_COLOR_PATTERN.test(color || "")) {
      fail(
        "invalid_creator_palette",
        "Creator colours must use six-digit hexadecimal values.",
      );
    }
    normalized[key] = color;
  }
  return normalized;
}

function normalizeDisplayName(publicCredit, value) {
  if (!publicCredit) {
    if (value !== null && value !== undefined && value !== "") {
      fail(
        "invalid_creator_attribution",
        "A private contribution cannot include a public display name.",
      );
    }
    return null;
  }
  if (typeof value !== "string") {
    fail(
      "invalid_creator_attribution",
      "Public creator credit requires a display name.",
    );
  }
  const normalized = value.trim().normalize("NFC");
  if (
    normalized.length === 0 ||
    normalized.length > MAX_DISPLAY_NAME_LENGTH ||
    CONTROL_CHARACTER_PATTERN.test(normalized)
  ) {
    fail(
      "invalid_creator_attribution",
      `Display names must contain 1–${MAX_DISPLAY_NAME_LENGTH} safe characters.`,
    );
  }
  return normalized;
}

function requireAttestation(attestations, key, message) {
  if (attestations?.[key] !== true) {
    fail("creator_consent_required", message);
  }
}

/**
 * Builds the exact public contribution wire document from safe form values.
 * Uploaded media remains separate and is never embedded in JSON or localStorage.
 */
export function createCreatorContributionRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail("invalid_creator_contribution", "Creator details are required.");
  }
  const assetKind = input.assetKind;
  if (!ASSET_KINDS.has(assetKind)) {
    fail("invalid_creator_asset_kind", "Choose a supported mock asset type.");
  }
  if (!STYLES.has(input.style)) {
    fail("invalid_creator_style", "Choose original, modern, or retro style.");
  }
  if (!RIGHTS_BASES.has(input.rightsBasis)) {
    fail(
      "invalid_creator_rights",
      "State whether you own the photo or have permission to use it.",
    );
  }
  const target = normalizeTarget(
    input.target || { worldReleaseId: null, featureId: null },
  );
  if (assetKind === "building" && target.featureId === null) {
    fail(
      "creator_target_required",
      "Select a building in the world before proposing a building mock-up.",
    );
  }

  const attestations = input.attestations;
  requireAttestation(
    attestations,
    "uploaderOwnsOrControlsPhoto",
    "You must own the photo or have permission from its owner.",
  );
  requireAttestation(
    attestations,
    "noMinorsDepicted",
    "Photos containing minors are not accepted in this preview.",
  );
  requireAttestation(
    attestations,
    "noOtherRecognizablePeople",
    "Remove bystanders and other recognizable people before uploading.",
  );
  requireAttestation(
    attestations,
    "generatorUseAllowed",
    "You must permit the reviewed generator workflow to use this photo.",
  );
  requireAttestation(
    attestations,
    "projectUseAllowed",
    "You must permit Vincity to review and use an approved result.",
  );
  requireAttestation(
    attestations,
    "noPropertyOwnershipClaim",
    "A contribution cannot claim legal ownership of a real place.",
  );

  let sourceKind;
  let depictedPerson = "none";
  let adultSubjectConsent = false;
  let capturedFromPublicPlace = false;
  let rightsBasis = input.rightsBasis;
  if (assetKind === "building") {
    sourceKind = "building-exterior";
    requireAttestation(
      attestations,
      "capturedFromPublicPlace",
      "Building reference photos must be taken lawfully from a public place.",
    );
    capturedFromPublicPlace = true;
  } else if (assetKind === "avatar") {
    if (!PORTRAIT_SUBJECTS.has(input.portraitSubject)) {
      fail(
        "invalid_portrait_subject",
        "An avatar photo must show you or a consenting adult.",
      );
    }
    requireAttestation(
      attestations,
      "adultSubjectConsent",
      "The adult shown in an avatar photo must explicitly consent.",
    );
    adultSubjectConsent = true;
    depictedPerson = input.portraitSubject;
    sourceKind =
      depictedPerson === "self" ? "selfie" : "authorized-adult-portrait";
    if (depictedPerson === "consenting-adult") rightsBasis = "authorized";
  } else if (assetKind === "tree") {
    sourceKind = "tree-photo";
  } else {
    sourceKind = "animal-photo";
  }

  const publicCredit = input.publicCredit === true;
  const contribution = {
    schemaVersion: 1,
    assetKind,
    target,
    customization: {
      style: input.style,
      palette: normalizePalette(input.palette),
    },
    attribution: {
      publicCredit,
      displayName: normalizeDisplayName(publicCredit, input.displayName),
    },
    contentPolicy: {
      genericInterpretation: true,
      exactReplica: false,
      brandedMarks: false,
    },
    rights: {
      sourceKind,
      rightsBasis,
      depictedPerson,
      adultSubjectConsent,
      noMinorsDepicted: true,
      noOtherRecognizablePeople: true,
      capturedFromPublicPlace,
      uploaderOwnsOrControlsPhoto: true,
      generatorUseAllowed: true,
      projectUseAllowed: true,
      noPropertyOwnershipClaim: true,
    },
  };
  return deepFreeze(contribution);
}

/** Validate a browser-selected source before decoding it. */
export function validateCreatorSourceImage(image) {
  if (
    !image ||
    !IMAGE_MEDIA_TYPES.has(image.type) ||
    !Number.isSafeInteger(image.size) ||
    image.size <= 0 ||
    image.size > MAX_SOURCE_IMAGE_BYTES ||
    typeof image.arrayBuffer !== "function"
  ) {
    fail(
      "invalid_creator_image",
      "Choose one JPEG, PNG, or WebP photo no larger than 12 MiB.",
    );
  }
  return image;
}

/** Return dimensions that fit the privacy/performance re-encoding boundary. */
export function fitCreatorImageDimensions(widthPx, heightPx) {
  if (
    !Number.isFinite(widthPx) ||
    !Number.isFinite(heightPx) ||
    widthPx <= 0 ||
    heightPx <= 0
  ) {
    fail("invalid_creator_image", "The selected photo has invalid dimensions.");
  }
  const scale = Math.min(
    1,
    MAX_IMAGE_DIMENSION / widthPx,
    MAX_IMAGE_DIMENSION / heightPx,
  );
  return deepFreeze({
    widthPx: Math.max(1, Math.round(widthPx * scale)),
    heightPx: Math.max(1, Math.round(heightPx * scale)),
  });
}

function validatePreparedImage(image) {
  if (
    !exactKeys(image, ["blob", "mediaType", "bytes", "widthPx", "heightPx"]) ||
    !IMAGE_MEDIA_TYPES.has(image.mediaType) ||
    !Number.isSafeInteger(image.bytes) ||
    image.bytes <= 0 ||
    image.bytes > MAX_UPLOAD_IMAGE_BYTES ||
    image.blob?.type !== image.mediaType ||
    image.blob?.size !== image.bytes ||
    typeof image.blob?.arrayBuffer !== "function" ||
    !Number.isSafeInteger(image.widthPx) ||
    !Number.isSafeInteger(image.heightPx) ||
    image.widthPx <= 0 ||
    image.heightPx <= 0 ||
    image.widthPx > MAX_IMAGE_DIMENSION ||
    image.heightPx > MAX_IMAGE_DIMENSION
  ) {
    fail(
      "invalid_prepared_creator_image",
      "The privacy-safe photo must be re-encoded, bounded, and use a supported format.",
    );
  }
  return image;
}

function encodeTime(timeMs) {
  let remaining = timeMs;
  let encoded = "";
  for (let index = 0; index < 10; index += 1) {
    encoded = ULID_ALPHABET[remaining % 32] + encoded;
    remaining = Math.floor(remaining / 32);
  }
  return encoded;
}

/** Create a standards-shaped ULID without adding a runtime dependency. */
export function createCreatorDraftId({
  nowMs = Date.now(),
  cryptoImpl = globalThis.crypto,
} = {}) {
  if (
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0 ||
    nowMs > 281_474_976_710_655 ||
    typeof cryptoImpl?.getRandomValues !== "function"
  ) {
    fail(
      "creator_draft_id_unavailable",
      "A valid clock and secure browser randomness are required.",
    );
  }
  const randomness = new Uint8Array(16);
  cryptoImpl.getRandomValues(randomness);
  const randomPart = [...randomness]
    .map((value) => ULID_ALPHABET[value & 31])
    .join("");
  return `${encodeTime(nowMs)}${randomPart}`;
}

function validUtcTimestamp(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function validateRemoteContributionId(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !CONTRIBUTION_ID_PATTERN.test(value)) {
    fail(
      "invalid_creator_contribution_id",
      "The creator contribution ID is not a valid ULID.",
    );
  }
  return value;
}

function requireRemoteContributionId(value) {
  const contributionId = validateRemoteContributionId(value);
  if (contributionId === null) {
    fail(
      "invalid_creator_contribution_id",
      "The creator contribution ID is required.",
    );
  }
  return contributionId;
}

export function createLocalCreatorDraft({
  id,
  createdAt,
  contribution,
  image,
  remoteContributionId = null,
}) {
  if (typeof id !== "string" || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) {
    fail("invalid_local_creator_draft", "Local creator draft ID is invalid.");
  }
  if (!validUtcTimestamp(createdAt)) {
    fail("invalid_local_creator_draft", "Local creator draft time is invalid.");
  }
  // Reconstructing through the form-independent wire validator is intentionally
  // strict: corrupt IndexedDB records must never be replayed to the API.
  validateCreatorContributionWire(contribution);
  validatePreparedImage(image);
  return Object.freeze({
    schemaVersion: 1,
    id,
    createdAt,
    remoteContributionId: validateRemoteContributionId(remoteContributionId),
    contribution,
    image: Object.freeze({ ...image }),
  });
}

/** Validate an already constructed wire request, including exact object keys. */
export function validateCreatorContributionWire(value) {
  if (
    !exactKeys(value, [
      "schemaVersion",
      "assetKind",
      "target",
      "customization",
      "attribution",
      "contentPolicy",
      "rights",
    ]) ||
    value.schemaVersion !== 1 ||
    !ASSET_KINDS.has(value.assetKind) ||
    !exactKeys(value.customization, ["style", "palette"]) ||
    !STYLES.has(value.customization.style) ||
    !exactKeys(value.attribution, ["publicCredit", "displayName"]) ||
    typeof value.attribution.publicCredit !== "boolean" ||
    !exactKeys(value.contentPolicy, [
      "genericInterpretation",
      "exactReplica",
      "brandedMarks",
    ]) ||
    value.contentPolicy.genericInterpretation !== true ||
    value.contentPolicy.exactReplica !== false ||
    value.contentPolicy.brandedMarks !== false ||
    !exactKeys(value.rights, [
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
    ])
  ) {
    fail(
      "invalid_creator_contribution",
      "The creator contribution contract is invalid or unsupported.",
    );
  }
  const target = normalizeTarget(value.target);
  const palette = normalizePalette(value.customization.palette);
  const displayName = normalizeDisplayName(
    value.attribution.publicCredit,
    value.attribution.displayName,
  );
  const rebuilt = createCreatorContributionRequest({
    assetKind: value.assetKind,
    target,
    style: value.customization.style,
    palette,
    publicCredit: value.attribution.publicCredit,
    displayName,
    rightsBasis: value.rights.rightsBasis,
    portraitSubject:
      value.rights.depictedPerson === "none"
        ? null
        : value.rights.depictedPerson,
    attestations: {
      adultSubjectConsent: value.rights.adultSubjectConsent,
      noMinorsDepicted: value.rights.noMinorsDepicted,
      noOtherRecognizablePeople: value.rights.noOtherRecognizablePeople,
      capturedFromPublicPlace: value.rights.capturedFromPublicPlace,
      uploaderOwnsOrControlsPhoto: value.rights.uploaderOwnsOrControlsPhoto,
      generatorUseAllowed: value.rights.generatorUseAllowed,
      projectUseAllowed: value.rights.projectUseAllowed,
      noPropertyOwnershipClaim: value.rights.noPropertyOwnershipClaim,
    },
  });
  if (JSON.stringify(rebuilt) !== JSON.stringify(value)) {
    fail(
      "invalid_creator_contribution",
      "The creator contribution contains inconsistent rights or policy values.",
    );
  }
  return rebuilt;
}

function responseContribution(payload, allowedStatuses) {
  const contribution = payload?.contribution;
  if (
    !contribution ||
    typeof contribution !== "object" ||
    Array.isArray(contribution) ||
    !CONTRIBUTION_ID_PATTERN.test(contribution.contributionId || "") ||
    !allowedStatuses.has(contribution.status)
  ) {
    fail(
      "invalid_creator_api_response",
      "The creator service returned an invalid contribution record.",
    );
  }
  return deepFreeze(structuredClone(contribution));
}

async function requestJson(fetchImpl, url, init, allowedStatuses) {
  let response;
  const {
    remoteContributionId = null,
    missingItemOn404 = false,
    ...requestInit
  } = init;
  try {
    response = await fetchImpl(url, {
      credentials: "same-origin",
      ...requestInit,
      headers: { Accept: "application/json", ...(requestInit.headers || {}) },
    });
  } catch {
    fail(
      "creator_api_unavailable",
      "The creator service could not be reached.",
      { fallbackAllowed: true, remoteContributionId },
    );
  }
  if (response?.status === 404 && missingItemOn404) {
    fail(
      "creator_contribution_not_found",
      "The saved creator contribution no longer exists on this server.",
      { remoteContributionId },
    );
  }
  if ([404, 405, 501].includes(response?.status)) {
    fail(
      "creator_api_unavailable",
      "This server does not provide the creator service yet.",
      { fallbackAllowed: true, remoteContributionId },
    );
  }
  if (!response?.ok) {
    fail(
      "creator_api_failed",
      `The creator service returned HTTP ${response?.status || 0}.`,
      { remoteContributionId },
    );
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    fail(
      "invalid_creator_api_response",
      "The creator service did not return valid JSON.",
      { remoteContributionId },
    );
  }
  return responseContribution(payload, allowedStatuses);
}

export function createCreatorContributionApi({
  fetchImpl,
  endpoint = "/api/v1/creator-contributions",
}) {
  if (typeof fetchImpl !== "function" || typeof endpoint !== "string") {
    fail(
      "creator_api_unavailable",
      "Creator submissions require an HTTP adapter and endpoint.",
    );
  }
  const base = endpoint.replace(/\/$/, "");
  return Object.freeze({
    async create(contribution) {
      const wire = validateCreatorContributionWire(contribution);
      return requestJson(
        fetchImpl,
        base,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(wire),
        },
        new Set(["awaiting-upload"]),
      );
    },
    async upload(contributionId, image) {
      const safeId = encodeURIComponent(
        requireRemoteContributionId(contributionId),
      );
      validatePreparedImage(image);
      return requestJson(
        fetchImpl,
        `${base}/${safeId}/source-image`,
        {
          method: "PUT",
          headers: { "Content-Type": image.mediaType },
          body: image.blob,
          remoteContributionId: contributionId,
          missingItemOn404: true,
        },
        new Set(["awaiting-upload"]),
      );
    },
    async queue(contributionId) {
      const safeId = encodeURIComponent(
        requireRemoteContributionId(contributionId),
      );
      return requestJson(
        fetchImpl,
        `${base}/${safeId}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ schemaVersion: 1 }),
          remoteContributionId: contributionId,
          missingItemOn404: true,
        },
        new Set(["queued", "generating", "needs-review"]),
      );
    },
    async get(contributionId) {
      const safeId = encodeURIComponent(
        requireRemoteContributionId(contributionId),
      );
      return requestJson(
        fetchImpl,
        `${base}/${safeId}`,
        {
          method: "GET",
          remoteContributionId: contributionId,
          missingItemOn404: true,
        },
        STATUS_VALUES,
      );
    },
    async submit(contribution, image, remoteContributionId = null) {
      let id = remoteContributionId;
      if (id) {
        try {
          const current = await this.get(id);
          if (
            ["queued", "generating", "needs-review"].includes(current.status)
          ) {
            return current;
          }
          if (current.status === "failed") {
            fail(
              "creator_generation_failed",
              "This contribution failed generation and needs review before retry.",
              { remoteContributionId: id },
            );
          }
        } catch (error) {
          if (error?.code !== "creator_contribution_not_found") throw error;
          id = null;
        }
      }
      if (!id) {
        const created = await this.create(contribution);
        id = created.contributionId;
      }
      try {
        await this.upload(id, image);
        return await this.queue(id);
      } catch (error) {
        if (error?.code !== "creator_contribution_not_found") throw error;
        const recreated = await this.create(contribution);
        await this.upload(recreated.contributionId, image);
        return this.queue(recreated.contributionId);
      }
    },
  });
}

function validateLocalDraftRecord(record) {
  if (
    !exactKeys(record, [
      "schemaVersion",
      "id",
      "createdAt",
      "remoteContributionId",
      "contribution",
      "image",
    ]) ||
    record.schemaVersion !== 1
  ) {
    fail(
      "invalid_local_creator_draft",
      "A locally stored creator draft is invalid.",
    );
  }
  return createLocalCreatorDraft(record);
}

export function createIndexedDbCreatorDraftStore(indexedDb) {
  if (!indexedDb || typeof indexedDb.open !== "function") {
    fail(
      "creator_draft_store_unavailable",
      "Offline creator drafts require IndexedDB.",
    );
  }
  const databasePromise = new Promise((resolve, reject) => {
    const request = indexedDb.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DRAFT_STORE_NAME)) {
        database.createObjectStore(DRAFT_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("The creator draft database upgrade is blocked."));
  });

  async function transact(mode, operation) {
    const database = await databasePromise;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(DRAFT_STORE_NAME, mode);
      let result = null;
      let request;
      try {
        request = operation(transaction.objectStore(DRAFT_STORE_NAME));
      } catch (error) {
        transaction.abort();
        reject(error);
        return;
      }
      request.onsuccess = () => {
        result = request.result ?? null;
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return Object.freeze({
    async get(id) {
      const result = await transact("readonly", (store) => store.get(id));
      return result === null ? null : validateLocalDraftRecord(result);
    },
    async list() {
      const results = await transact("readonly", (store) => store.getAll());
      if (!Array.isArray(results)) {
        fail(
          "invalid_local_creator_draft",
          "The local creator draft index is invalid.",
        );
      }
      return Object.freeze(
        results
          .map(validateLocalDraftRecord)
          .sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
      );
    },
    put(record) {
      const valid = validateLocalDraftRecord(record);
      return transact("readwrite", (store) => store.put(valid));
    },
    delete(id) {
      return transact("readwrite", (store) => store.delete(id));
    },
  });
}

export const CREATOR_CONTRIBUTION_LIMITS = deepFreeze({
  maxSourceImageBytes: MAX_SOURCE_IMAGE_BYTES,
  maxUploadImageBytes: MAX_UPLOAD_IMAGE_BYTES,
  maxImageDimension: MAX_IMAGE_DIMENSION,
  maxDisplayNameLength: MAX_DISPLAY_NAME_LENGTH,
  databaseName: DATABASE_NAME,
  draftStoreName: DRAFT_STORE_NAME,
});

export const CREATOR_PALETTES = deepFreeze({
  coastal: { primary: "#E8E1D3", secondary: "#277D75", accent: "#E3A44B" },
  modern: { primary: "#E7EBE8", secondary: "#425B56", accent: "#D27C42" },
  retro: { primary: "#D9B38C", secondary: "#7E4F3B", accent: "#2F6E68" },
  tropical: { primary: "#F2D59C", secondary: "#31866F", accent: "#CF5F45" },
});
