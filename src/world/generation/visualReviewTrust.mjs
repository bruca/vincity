// @ts-check

import {
  createHash,
  createPublicKey,
  verify as verifySignature,
} from "node:crypto";
import {
  EngineContractError,
  assertIdentifier,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";
import { assertJsonSchema, loadJsonSchema } from "./jsonSchemaValidation.mjs";

const TRUSTED_CURATOR_REGISTRY_SCHEMA = loadJsonSchema(
  new URL("./schemas/trusted-curator-registry.schema.json", import.meta.url),
);
const VISUAL_REVIEW_ATTESTATION_SCHEMA = loadJsonSchema(
  new URL("./schemas/visual-review-attestation.schema.json", import.meta.url),
);

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const NON_HUMAN_IDENTITY_PATTERN =
  /(?:^|[-_\s])(?:bot|ci|fixture|robot|system|test|unknown|automation)(?:$|[-_\s])/i;
const REGISTRY_KEYS = Object.freeze([
  "schemaVersion",
  "registryId",
  "curators",
]);
const CURATOR_KEYS = Object.freeze([
  "curatorId",
  "displayName",
  "status",
  "scope",
  "addedAt",
  "revokedAt",
  "publicKey",
]);
const PUBLIC_KEY_KEYS = Object.freeze(["algorithm", "format", "sha256", "pem"]);
const ATTESTATION_PAYLOAD_KEYS = Object.freeze([
  "schemaVersion",
  "promotionId",
  "kind",
  "registryId",
  "curatorId",
  "baseWorldReleaseId",
  "newWorldReleaseId",
  "packId",
  "featureId",
  "candidateId",
  "approvedSha256",
  "approvedValidationSha256",
  "approvedProvenanceSha256",
  "approvedInputRightsSha256",
  "approvedOutputLicenseSha256",
  "reviewedAt",
  "notes",
]);
const ATTESTATION_KEYS = Object.freeze([
  ...ATTESTATION_PAYLOAD_KEYS,
  "signature",
]);
const SIGNATURE_KEYS = Object.freeze([
  "algorithm",
  "encoding",
  "keySha256",
  "value",
]);
const EXPECTED_EVIDENCE_KEYS = Object.freeze([
  "baseWorldReleaseId",
  "packId",
  "featureId",
  "candidateId",
  "candidateSha256",
  "validationSha256",
  "provenanceSha256",
  "inputRightsSha256",
  "outputLicenseSha256",
]);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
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

function assertExactObject(value, expectedKeys, code, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(code, `${label} must be an object with an exact shape.`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(code, `${label} must contain only its documented fields.`);
  }
}

function assertSha256(value, code, label) {
  if (
    typeof value !== "string" ||
    !SHA256_PATTERN.test(value) ||
    value === "0".repeat(64)
  ) {
    fail(code, `${label} must be a non-placeholder lowercase SHA-256 hash.`);
  }
}

function assertUtcTimestamp(value, code, label) {
  if (
    typeof value !== "string" ||
    !UTC_TIMESTAMP_PATTERN.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    fail(code, `${label} must be a UTC RFC 3339 timestamp.`);
  }
}

function assertKnownHumanText(value, code, label) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    value.length < 3 ||
    value.length > 128 ||
    value.normalize("NFC") !== value ||
    NON_HUMAN_IDENTITY_PATTERN.test(value)
  ) {
    fail(
      code,
      `${label} must identify a named human, not a fixture, bot, CI, system, test, or automation identity.`,
    );
  }
}

/** Return the SHA-256 identity of a canonical Ed25519 SPKI public key. */
export function spkiPublicKeySha256(publicKeyPem) {
  if (
    typeof publicKeyPem !== "string" ||
    publicKeyPem.length < 100 ||
    publicKeyPem.length > 256 ||
    publicKeyPem.includes("\0")
  ) {
    fail(
      "invalid_curator_public_key",
      "Curator public keys must be bounded canonical Ed25519 SPKI PEM text.",
    );
  }
  let key;
  try {
    key = createPublicKey(publicKeyPem);
  } catch {
    fail(
      "invalid_curator_public_key",
      "Curator public keys must be valid Ed25519 SPKI PEM keys.",
    );
  }
  if (key.asymmetricKeyType !== "ed25519") {
    fail("invalid_curator_public_key", "Curator public keys must use Ed25519.");
  }
  const canonicalPem = key.export({ type: "spki", format: "pem" }).toString();
  if (canonicalPem !== publicKeyPem) {
    fail(
      "invalid_curator_public_key",
      "Curator public keys must use canonical SPKI PEM encoding.",
    );
  }
  return sha256(key.export({ type: "spki", format: "der" }));
}

/** Validate the checked trust-root shape. An empty registry is valid and trusts nobody. */
export function defineTrustedCuratorRegistry(input) {
  const registry = cloneJson(input, "trusted curator registry");
  assertJsonSchema(TRUSTED_CURATOR_REGISTRY_SCHEMA, registry, {
    code: "invalid_curator_registry",
    label: "Trusted curator registry",
  });
  assertExactObject(
    registry,
    REGISTRY_KEYS,
    "invalid_curator_registry",
    "Trusted curator registry",
  );
  if (registry.schemaVersion !== 1) {
    fail(
      "unsupported_curator_registry_schema",
      "Trusted curator registries must use schema version 1.",
    );
  }
  assertIdentifier(registry.registryId, "trusted curator registry id");
  if (!Array.isArray(registry.curators) || registry.curators.length > 64) {
    fail(
      "invalid_curator_registry",
      "Trusted curator registry must contain at most 64 curator records.",
    );
  }
  const ids = new Set();
  const keyHashes = new Set();
  for (const curator of registry.curators) {
    assertExactObject(
      curator,
      CURATOR_KEYS,
      "invalid_curator_registry",
      "Trusted curator record",
    );
    assertIdentifier(curator.curatorId, "trusted curator id");
    assertKnownHumanText(
      curator.displayName,
      "invalid_curator_registry",
      "Trusted curator display name",
    );
    if (
      !new Set(["active", "revoked"]).has(curator.status) ||
      curator.scope !== "world-visual-review"
    ) {
      fail(
        "invalid_curator_registry",
        "Curators require active/revoked status and world-visual-review scope.",
      );
    }
    assertUtcTimestamp(
      curator.addedAt,
      "invalid_curator_registry",
      "Curator admission time",
    );
    if (curator.status === "active") {
      if (curator.revokedAt !== null) {
        fail(
          "invalid_curator_registry",
          "Active curators cannot carry a revocation time.",
        );
      }
    } else {
      assertUtcTimestamp(
        curator.revokedAt,
        "invalid_curator_registry",
        "Curator revocation time",
      );
      if (Date.parse(curator.revokedAt) < Date.parse(curator.addedAt)) {
        fail(
          "invalid_curator_registry",
          "Curator revocation cannot precede admission.",
        );
      }
    }
    assertExactObject(
      curator.publicKey,
      PUBLIC_KEY_KEYS,
      "invalid_curator_registry",
      "Curator public key",
    );
    if (
      curator.publicKey.algorithm !== "Ed25519" ||
      curator.publicKey.format !== "spki-pem"
    ) {
      fail(
        "invalid_curator_public_key",
        "Curator public keys must declare Ed25519 SPKI PEM.",
      );
    }
    assertSha256(
      curator.publicKey.sha256,
      "invalid_curator_public_key",
      "Curator public key hash",
    );
    if (
      spkiPublicKeySha256(curator.publicKey.pem) !== curator.publicKey.sha256
    ) {
      fail(
        "curator_public_key_hash_mismatch",
        "Curator public key bytes do not match their registered hash.",
      );
    }
    if (ids.has(curator.curatorId) || keyHashes.has(curator.publicKey.sha256)) {
      fail(
        "duplicate_curator_registry_entry",
        "Curator identifiers and public keys must be unique.",
      );
    }
    ids.add(curator.curatorId);
    keyHashes.add(curator.publicKey.sha256);
  }
  return deepFreeze(registry);
}

function defineAttestationPayload(input) {
  const payload = cloneJson(input, "visual review attestation payload");
  assertExactObject(
    payload,
    ATTESTATION_PAYLOAD_KEYS,
    "invalid_visual_review_attestation",
    "Visual review attestation payload",
  );
  if (
    payload.schemaVersion !== 1 ||
    payload.kind !== "human-curator-attestation"
  ) {
    fail(
      "unsupported_visual_review_attestation",
      "Visual review attestations require schema version 1 and human-curator-attestation kind.",
    );
  }
  for (const [value, label] of [
    [payload.promotionId, "visual review promotion id"],
    [payload.registryId, "visual review registry id"],
    [payload.curatorId, "visual review curator id"],
    [payload.baseWorldReleaseId, "base world release id"],
    [payload.newWorldReleaseId, "new world release id"],
    [payload.packId, "world pack id"],
    [payload.featureId, "visual feature id"],
    [payload.candidateId, "visual candidate id"],
  ]) {
    assertIdentifier(value, label);
  }
  if (payload.baseWorldReleaseId === payload.newWorldReleaseId) {
    fail(
      "invalid_visual_review_attestation",
      "Visual review attestation must target a distinct new world release.",
    );
  }
  for (const [value, label] of [
    [payload.approvedSha256, "Approved candidate hash"],
    [payload.approvedValidationSha256, "Approved validation hash"],
    [payload.approvedProvenanceSha256, "Approved provenance hash"],
    [payload.approvedInputRightsSha256, "Approved input-rights hash"],
    [payload.approvedOutputLicenseSha256, "Approved output-licence hash"],
  ]) {
    assertSha256(value, "invalid_visual_review_hash", label);
  }
  assertUtcTimestamp(
    payload.reviewedAt,
    "invalid_visual_review_attestation",
    "Visual review time",
  );
  if (
    typeof payload.notes !== "string" ||
    payload.notes !== payload.notes.trim() ||
    payload.notes.length < 12 ||
    payload.notes.length > 2_000 ||
    payload.notes.normalize("NFC") !== payload.notes
  ) {
    fail(
      "invalid_visual_review_attestation",
      "Visual review notes must be explicit bounded NFC text.",
    );
  }
  return deepFreeze(payload);
}

/** Exact canonical bytes a curator signs with an Ed25519 private key. */
export function serializeVisualReviewAttestationPayload(input) {
  return Buffer.from(stableJson(defineAttestationPayload(input)), "utf8");
}

/** Verify the signature and exact expected candidate evidence against the trust registry. */
export function verifySignedVisualReviewAttestation({
  input,
  registry: registryInput,
  expected,
}) {
  const registry = defineTrustedCuratorRegistry(registryInput);
  assertExactObject(
    expected,
    EXPECTED_EVIDENCE_KEYS,
    "invalid_visual_review_expectation",
    "Expected visual review evidence",
  );
  for (const [value, label] of [
    [expected.baseWorldReleaseId, "expected base world release id"],
    [expected.packId, "expected world pack id"],
    [expected.featureId, "expected visual feature id"],
    [expected.candidateId, "expected visual candidate id"],
  ]) {
    assertIdentifier(value, label);
  }
  for (const [value, label] of [
    [expected.candidateSha256, "Expected candidate hash"],
    [expected.validationSha256, "Expected validation hash"],
    [expected.provenanceSha256, "Expected provenance hash"],
    [expected.inputRightsSha256, "Expected input-rights hash"],
    [expected.outputLicenseSha256, "Expected output-licence hash"],
  ]) {
    assertSha256(value, "invalid_visual_review_expectation", label);
  }
  const attestation = cloneJson(input, "signed visual review attestation");
  assertJsonSchema(VISUAL_REVIEW_ATTESTATION_SCHEMA, attestation, {
    code: "invalid_visual_review_attestation",
    label: "Signed visual review attestation",
  });
  assertExactObject(
    attestation,
    ATTESTATION_KEYS,
    "invalid_visual_review_attestation",
    "Signed visual review attestation",
  );
  const payload = Object.fromEntries(
    ATTESTATION_PAYLOAD_KEYS.map((key) => [key, attestation[key]]),
  );
  const definedPayload = defineAttestationPayload(payload);
  assertExactObject(
    attestation.signature,
    SIGNATURE_KEYS,
    "invalid_visual_review_signature",
    "Visual review signature",
  );
  if (
    definedPayload.registryId !== registry.registryId ||
    definedPayload.baseWorldReleaseId !== expected.baseWorldReleaseId ||
    definedPayload.packId !== expected.packId ||
    definedPayload.featureId !== expected.featureId ||
    definedPayload.candidateId !== expected.candidateId ||
    definedPayload.approvedSha256 !== expected.candidateSha256 ||
    definedPayload.approvedValidationSha256 !== expected.validationSha256 ||
    definedPayload.approvedProvenanceSha256 !== expected.provenanceSha256 ||
    definedPayload.approvedInputRightsSha256 !== expected.inputRightsSha256 ||
    definedPayload.approvedOutputLicenseSha256 !== expected.outputLicenseSha256
  ) {
    fail(
      "visual_review_binding_mismatch",
      "Signed review must bind the exact release, feature, candidate, validation, provenance, input-rights, and output-licence records.",
    );
  }
  const curator = registry.curators.find(
    ({ curatorId }) => curatorId === definedPayload.curatorId,
  );
  if (!curator || curator.status !== "active") {
    fail(
      "untrusted_visual_curator",
      "Visual review curator is not active in the trusted registry.",
    );
  }
  if (Date.parse(definedPayload.reviewedAt) < Date.parse(curator.addedAt)) {
    fail(
      "untrusted_visual_curator",
      "Visual review predates curator admission to the trusted registry.",
    );
  }
  if (
    attestation.signature.algorithm !== "Ed25519" ||
    attestation.signature.encoding !== "base64" ||
    attestation.signature.keySha256 !== curator.publicKey.sha256
  ) {
    fail(
      "invalid_visual_review_signature",
      "Visual review signature must use the curator's registered Ed25519 key.",
    );
  }
  const encodedSignature = attestation.signature.value;
  const signatureBytes =
    typeof encodedSignature === "string"
      ? Buffer.from(encodedSignature, "base64")
      : Buffer.alloc(0);
  if (
    typeof encodedSignature !== "string" ||
    !BASE64_PATTERN.test(encodedSignature) ||
    signatureBytes.length !== 64 ||
    signatureBytes.toString("base64") !== encodedSignature
  ) {
    fail(
      "invalid_visual_review_signature",
      "Visual review signature must use canonical base64 encoding.",
    );
  }
  let verified = false;
  try {
    verified = verifySignature(
      null,
      serializeVisualReviewAttestationPayload(definedPayload),
      createPublicKey(curator.publicKey.pem),
      signatureBytes,
    );
  } catch {
    verified = false;
  }
  if (!verified) {
    fail(
      "visual_review_signature_failed",
      "Visual review signature does not verify against the trusted curator key.",
    );
  }
  return deepFreeze({
    attestation: {
      ...definedPayload,
      signature: { ...attestation.signature },
    },
    curator: {
      curatorId: curator.curatorId,
      publicKeySha256: curator.publicKey.sha256,
    },
  });
}

export const VISUAL_REVIEW_TRUST = deepFreeze({
  registrySchemaVersion: 1,
  attestationSchemaVersion: 1,
  scope: "world-visual-review",
  signatureAlgorithm: "Ed25519",
  signatureEncoding: "base64",
  schemas: {
    trustedCuratorRegistry: TRUSTED_CURATOR_REGISTRY_SCHEMA.$id,
    visualReviewAttestation: VISUAL_REVIEW_ATTESTATION_SCHEMA.$id,
  },
});
