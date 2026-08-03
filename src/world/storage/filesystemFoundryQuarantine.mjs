// @ts-check

import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  link,
  mkdir,
  open,
  readFile,
  realpath,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import {
  cloneJson as cloneContractJson,
  deepFreeze,
} from "../../engine/contracts.mjs";
import {
  defineFoundryProviderManifest,
  foundryProviderManifestSha256,
} from "../generation/foundryWorker.mjs";

const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const ZERO_SHA256 = "0".repeat(64);
const MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
const MAX_METADATA_BYTES = 128 * 1024;
const MAX_IDENTIFIER_BYTES = 128;
const MAX_PROVENANCE_DEPTH = 16;
const MAX_PROVENANCE_NODES = 512;
const QUARANTINE_ID_PATTERN = /^foundry-([a-f0-9]{64})$/;
const RIGHTS_BASES = new Set(["licensed", "owned", "synthetic"]);
const UNKNOWN_TEXT_PATTERN = /^(?:latest|n\/?a|none|unknown|unspecified)$/i;
const PROVENANCE_KEYS = Object.freeze([
  "providerManifestSha256",
  "providerManifest",
  "generator",
  "promptOrRecipeSha256",
  "inputRights",
  "seed",
]);
const GENERATOR_KEYS = Object.freeze([
  "kind",
  "providerId",
  "modelId",
  "version",
]);
const INPUT_RIGHTS_KEYS = Object.freeze([
  "inputId",
  "sha256",
  "rightsBasis",
  "licenseId",
  "rightsReviewed",
  "generatorUseAllowed",
]);

export const FOUNDRY_QUARANTINE_RELATIVE_DIRECTORY =
  "data/generated/private/foundry-quarantine";

export class FoundryQuarantineError extends Error {
  constructor(code, message, options = undefined) {
    super(message, options);
    this.name = "FoundryQuarantineError";
    this.code = code;
  }
}

function fail(code, message, options = undefined) {
  throw new FoundryQuarantineError(code, message, options);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function isContained(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function stableJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableJson(entry)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function cloneJson(value, label) {
  try {
    return cloneContractJson(value, label);
  } catch (error) {
    fail(
      "invalid_quarantine_candidate",
      `${label} must contain only JSON-compatible metadata.`,
      { cause: error },
    );
  }
}

function assertBoundedText(value, label, maximumBytes = MAX_IDENTIFIER_BYTES) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value !== value.trim() ||
    value.normalize("NFC") !== value ||
    Buffer.byteLength(value, "utf8") > maximumBytes ||
    UNKNOWN_TEXT_PATTERN.test(value)
  ) {
    fail(
      "invalid_quarantine_provenance",
      `${label} must be explicit, bounded, trimmed NFC text.`,
    );
  }
}

function assertSha256(value, label) {
  if (
    typeof value !== "string" ||
    !SHA256_PATTERN.test(value) ||
    value === ZERO_SHA256
  ) {
    fail(
      "invalid_quarantine_provenance",
      `${label} must be a non-placeholder lowercase SHA-256 hash.`,
    );
  }
}

/**
 * Bound untrusted metadata before JSON cloning or recursive canonicalization.
 * JSON has no cycles or shared object identity, so repeated references are
 * rejected together with excessive depth, nodes, and UTF-8 string bytes.
 */
function assertBoundedJson(value, label) {
  const seen = new Set();
  const pending = [{ value, depth: 0 }];
  let nodes = 0;
  let stringBytes = 0;

  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || current.depth > MAX_PROVENANCE_DEPTH) {
      fail(
        "quarantine_metadata_limit_exceeded",
        `${label} exceeds the maximum JSON depth.`,
      );
    }
    const entry = current.value;
    if (entry === null || typeof entry === "boolean") continue;
    if (typeof entry === "number") {
      if (!Number.isFinite(entry)) {
        fail(
          "invalid_quarantine_provenance",
          `${label} must contain only finite JSON numbers.`,
        );
      }
      continue;
    }
    if (typeof entry === "string") {
      stringBytes += Buffer.byteLength(entry, "utf8");
      if (stringBytes > MAX_METADATA_BYTES) {
        fail(
          "quarantine_metadata_limit_exceeded",
          `${label} exceeds the maximum string-byte budget.`,
        );
      }
      continue;
    }
    if (typeof entry !== "object" || seen.has(entry)) {
      fail(
        "invalid_quarantine_provenance",
        `${label} must be acyclic JSON data.`,
      );
    }
    seen.add(entry);
    nodes += 1;
    if (nodes > MAX_PROVENANCE_NODES) {
      fail(
        "quarantine_metadata_limit_exceeded",
        `${label} exceeds the maximum JSON node budget.`,
      );
    }
    if (Array.isArray(entry)) {
      if (entry.length > MAX_PROVENANCE_NODES) {
        fail(
          "quarantine_metadata_limit_exceeded",
          `${label} contains an oversized array.`,
        );
      }
      for (const child of entry) {
        pending.push({ value: child, depth: current.depth + 1 });
      }
    } else {
      let propertyCount = 0;
      for (const key in entry) {
        if (!Object.hasOwn(entry, key)) continue;
        propertyCount += 1;
        if (propertyCount > MAX_PROVENANCE_NODES) {
          fail(
            "quarantine_metadata_limit_exceeded",
            `${label} contains an oversized object.`,
          );
        }
        stringBytes += Buffer.byteLength(key, "utf8");
        if (stringBytes > MAX_METADATA_BYTES) {
          fail(
            "quarantine_metadata_limit_exceeded",
            `${label} exceeds the maximum string-byte budget.`,
          );
        }
        pending.push({ value: entry[key], depth: current.depth + 1 });
      }
    }
  }
}

function assertPrivateDirectory(information) {
  if ((information.mode & 0o077) !== 0) {
    fail(
      "insecure_quarantine_permissions",
      "Quarantine storage directories must not allow group or public access.",
    );
  }
}

function assertIdentifier(value, label) {
  if (
    typeof value !== "string" ||
    !IDENTIFIER_PATTERN.test(value) ||
    Buffer.byteLength(value, "utf8") > MAX_IDENTIFIER_BYTES
  ) {
    fail(
      "invalid_quarantine_candidate",
      `${label} must be a lowercase kebab-case identifier.`,
    );
  }
}

function assertExactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_quarantine_candidate", `${label} must be an object.`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(
      "invalid_quarantine_candidate",
      `${label} must contain only its documented fields.`,
    );
  }
}

function defineProvenance(input) {
  assertBoundedJson(input, "Quarantine provenance");
  assertExactKeys(input, PROVENANCE_KEYS, "Quarantine provenance");
  assertSha256(input.providerManifestSha256, "Provider manifest digest");

  let providerManifest;
  try {
    providerManifest = defineFoundryProviderManifest(input.providerManifest);
  } catch (error) {
    fail(
      "invalid_quarantine_provenance",
      "Quarantine provenance contains an invalid provider manifest.",
      { cause: error },
    );
  }
  if (
    foundryProviderManifestSha256(providerManifest) !==
    input.providerManifestSha256
  ) {
    fail(
      "quarantine_provider_manifest_mismatch",
      "Quarantine provenance must bind the exact provider manifest digest.",
    );
  }

  assertExactKeys(input.generator, GENERATOR_KEYS, "Quarantine generator");
  if (
    input.generator.kind !== providerManifest.generator.kind ||
    input.generator.providerId !== providerManifest.providerId ||
    input.generator.modelId !== providerManifest.generator.modelId ||
    input.generator.version !== providerManifest.generator.version
  ) {
    fail(
      "quarantine_provider_manifest_mismatch",
      "Quarantine generator metadata must match its provider manifest.",
    );
  }
  assertSha256(input.promptOrRecipeSha256, "Prompt or recipe digest");
  assertBoundedText(input.seed, "Generation seed");

  if (
    !Array.isArray(input.inputRights) ||
    input.inputRights.length === 0 ||
    input.inputRights.length > 16
  ) {
    fail(
      "invalid_quarantine_provenance",
      "Quarantine provenance requires between one and 16 input-rights records.",
    );
  }
  const inputIds = new Set();
  const inputDigests = new Set();
  for (const rights of input.inputRights) {
    assertExactKeys(rights, INPUT_RIGHTS_KEYS, "Input-rights record");
    assertIdentifier(rights.inputId, "Foundry input id");
    assertSha256(rights.sha256, `Input ${rights.inputId} digest`);
    assertBoundedText(rights.licenseId, `Input ${rights.inputId} licence id`);
    if (
      !RIGHTS_BASES.has(rights.rightsBasis) ||
      rights.rightsReviewed !== true ||
      rights.generatorUseAllowed !== true
    ) {
      fail(
        "invalid_quarantine_provenance",
        "Quarantine input rights must be reviewed and permit generator use.",
      );
    }
    if (inputIds.has(rights.inputId) || inputDigests.has(rights.sha256)) {
      fail(
        "invalid_quarantine_provenance",
        "Quarantine input-rights identifiers and digests must be unique.",
      );
    }
    inputIds.add(rights.inputId);
    inputDigests.add(rights.sha256);
  }
  return cloneJson(input, "Quarantine provenance");
}

function copyBytes(value) {
  if (!(value instanceof Uint8Array)) {
    fail(
      "invalid_quarantine_artifact",
      "Quarantine artifact bytes must be a Uint8Array.",
    );
  }
  if (value.byteLength === 0 || value.byteLength > MAX_ARTIFACT_BYTES) {
    fail(
      "invalid_quarantine_artifact",
      "Quarantine artifacts must be between 1 byte and 64 MiB.",
    );
  }
  return Buffer.from(value);
}

function definePutCandidateInput(input) {
  assertExactKeys(
    input,
    [
      "schemaVersion",
      "jobId",
      "candidateId",
      "requestId",
      "artifact",
      "provenance",
    ],
    "Quarantine candidate",
  );
  if (input.schemaVersion !== 1) {
    fail(
      "unsupported_quarantine_schema",
      "Quarantine candidates must use schema version 1.",
    );
  }
  assertIdentifier(input.jobId, "Foundry job id");
  assertIdentifier(input.candidateId, "Foundry candidate id");
  assertIdentifier(input.requestId, "Foundry request id");
  assertExactKeys(
    input.artifact,
    ["artifactKind", "mediaType", "sha256", "bytes"],
    "Quarantine artifact",
  );
  if (
    typeof input.artifact.artifactKind !== "string" ||
    input.artifact.artifactKind.length === 0 ||
    input.artifact.artifactKind.length > MAX_IDENTIFIER_BYTES ||
    typeof input.artifact.mediaType !== "string" ||
    input.artifact.mediaType.length === 0 ||
    input.artifact.mediaType.length > 128 ||
    typeof input.artifact.sha256 !== "string" ||
    !SHA256_PATTERN.test(input.artifact.sha256)
  ) {
    fail(
      "invalid_quarantine_artifact",
      "Quarantine artifact metadata is invalid.",
    );
  }
  const provenance = defineProvenance(input.provenance);
  if (
    input.artifact.artifactKind !==
      provenance.providerManifest.output.artifactKind ||
    input.artifact.mediaType !== provenance.providerManifest.output.mediaType
  ) {
    fail(
      "quarantine_provider_manifest_mismatch",
      "Quarantine artifact metadata must match its provider manifest.",
    );
  }
  const artifactBytes = copyBytes(input.artifact.bytes);
  if (artifactBytes.length > provenance.providerManifest.output.maxBytes) {
    fail(
      "quarantine_provider_output_limit_exceeded",
      "Quarantine artifact bytes exceed the reviewed provider output limit.",
    );
  }
  if (
    input.artifact.bytes.byteLength !== artifactBytes.length ||
    input.artifact.sha256 !== sha256(artifactBytes)
  ) {
    fail(
      "quarantine_artifact_mismatch",
      "Quarantine artifact bytes do not match their declared digest and size.",
    );
  }
  const metadata = cloneJson(
    {
      schemaVersion: input.schemaVersion,
      jobId: input.jobId,
      candidateId: input.candidateId,
      requestId: input.requestId,
      artifact: {
        artifactKind: input.artifact.artifactKind,
        mediaType: input.artifact.mediaType,
        sha256: input.artifact.sha256,
        bytes: artifactBytes.length,
      },
      provenance,
    },
    "Quarantine candidate",
  );
  if (Buffer.byteLength(stableJson(metadata), "utf8") > MAX_METADATA_BYTES) {
    fail(
      "quarantine_metadata_limit_exceeded",
      "Quarantine candidate metadata must not exceed 128 KiB.",
    );
  }
  return { artifactBytes, metadata };
}

/** Validate the exact metadata-only form persisted beside private bytes. */
function defineStoredCandidateMetadata(input) {
  assertBoundedJson(input, "Stored quarantine candidate");
  assertExactKeys(
    input,
    [
      "schemaVersion",
      "jobId",
      "candidateId",
      "requestId",
      "artifact",
      "provenance",
    ],
    "Stored quarantine candidate",
  );
  if (input.schemaVersion !== 1) {
    fail(
      "unsupported_quarantine_schema",
      "Stored quarantine candidates must use schema version 1.",
    );
  }
  assertIdentifier(input.jobId, "Stored Foundry job id");
  assertIdentifier(input.candidateId, "Stored Foundry candidate id");
  assertIdentifier(input.requestId, "Stored Foundry request id");
  assertExactKeys(
    input.artifact,
    ["artifactKind", "mediaType", "sha256", "bytes"],
    "Stored quarantine artifact",
  );
  if (
    typeof input.artifact.artifactKind !== "string" ||
    input.artifact.artifactKind.length === 0 ||
    input.artifact.artifactKind.length > MAX_IDENTIFIER_BYTES ||
    typeof input.artifact.mediaType !== "string" ||
    input.artifact.mediaType.length === 0 ||
    input.artifact.mediaType.length > 128 ||
    !SHA256_PATTERN.test(input.artifact.sha256) ||
    !Number.isSafeInteger(input.artifact.bytes) ||
    input.artifact.bytes <= 0 ||
    input.artifact.bytes > MAX_ARTIFACT_BYTES
  ) {
    fail(
      "invalid_quarantine_artifact",
      "Stored quarantine artifact metadata is invalid.",
    );
  }
  const provenance = defineProvenance(input.provenance);
  if (
    input.artifact.artifactKind !==
      provenance.providerManifest.output.artifactKind ||
    input.artifact.mediaType !== provenance.providerManifest.output.mediaType
  ) {
    fail(
      "quarantine_provider_manifest_mismatch",
      "Stored artifact metadata must match its provider manifest.",
    );
  }
  if (input.artifact.bytes > provenance.providerManifest.output.maxBytes) {
    fail(
      "quarantine_provider_output_limit_exceeded",
      "Stored artifact bytes exceed the reviewed provider output limit.",
    );
  }
  const metadata = cloneJson(
    {
      schemaVersion: input.schemaVersion,
      jobId: input.jobId,
      candidateId: input.candidateId,
      requestId: input.requestId,
      artifact: { ...input.artifact },
      provenance,
    },
    "Stored quarantine candidate",
  );
  if (Buffer.byteLength(stableJson(metadata), "utf8") > MAX_METADATA_BYTES) {
    fail(
      "quarantine_metadata_limit_exceeded",
      "Stored quarantine metadata must not exceed 128 KiB.",
    );
  }
  return deepFreeze(metadata);
}

async function ensurePlainDirectory(directory, rootRealPath) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const information = await lstat(directory);
  if (!information.isDirectory() || information.isSymbolicLink()) {
    fail(
      "unsafe_quarantine_path",
      "Quarantine storage directories must not be symbolic links.",
    );
  }
  assertPrivateDirectory(information);
  const resolved = await realpath(directory);
  if (resolved !== rootRealPath && !isContained(rootRealPath, resolved)) {
    fail(
      "unsafe_quarantine_path",
      "Quarantine storage resolved outside its configured root.",
    );
  }
  return resolved;
}

async function verifyExisting(filePath, expectedBytes, expectedSha256) {
  const information = await lstat(filePath);
  if (!information.isFile() || information.isSymbolicLink()) {
    fail(
      "quarantine_object_conflict",
      "A quarantine object path is not a regular file.",
    );
  }
  if (information.size !== expectedBytes.length) {
    fail(
      "quarantine_object_conflict",
      "An existing quarantine object has an unexpected size.",
    );
  }
  const existing = await readFile(filePath);
  if (sha256(existing) !== expectedSha256 || !existing.equals(expectedBytes)) {
    fail(
      "quarantine_object_conflict",
      "An existing quarantine object failed content verification.",
    );
  }
}

async function writeContentAddressed(rootRealPath, category, digest, bytes) {
  const categoryDirectory = path.join(rootRealPath, category);
  const prefixDirectory = path.join(categoryDirectory, digest.slice(0, 2));
  await ensurePlainDirectory(categoryDirectory, rootRealPath);
  const prefixRealPath = await ensurePlainDirectory(
    prefixDirectory,
    rootRealPath,
  );
  const destination = path.join(prefixRealPath, digest);
  if (!isContained(rootRealPath, destination)) {
    fail(
      "unsafe_quarantine_path",
      "Quarantine object path escaped its configured root.",
    );
  }

  try {
    await verifyExisting(destination, bytes, digest);
    return;
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const temporary = path.join(
    prefixRealPath,
    `.${digest}.${randomBytes(12).toString("hex")}.tmp`,
  );
  let handle;
  try {
    handle = await open(temporary, "wx", 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    try {
      await link(temporary, destination);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      await verifyExisting(destination, bytes, digest);
    }
  } finally {
    if (handle) await handle.close().catch(() => undefined);
    await unlink(temporary).catch((error) => {
      if (error?.code !== "ENOENT") throw error;
    });
  }
}

async function readPrivateContentAddressed({
  rootRealPath,
  category,
  digest,
  expectedBytes = undefined,
  maximumBytes,
}) {
  let current = rootRealPath;
  for (const component of [category, digest.slice(0, 2)]) {
    current = path.join(current, component);
    let information;
    try {
      information = await lstat(current);
    } catch (error) {
      fail(
        "quarantine_candidate_not_found",
        "The requested quarantine candidate does not exist.",
        { cause: error },
      );
    }
    if (!information.isDirectory() || information.isSymbolicLink()) {
      fail(
        "unsafe_quarantine_path",
        "Quarantine read paths must contain only plain directories.",
      );
    }
    assertPrivateDirectory(information);
    const resolved = await realpath(current);
    if (!isContained(rootRealPath, resolved)) {
      fail(
        "unsafe_quarantine_path",
        "Quarantine read path escaped its private root.",
      );
    }
    current = resolved;
  }

  const candidate = path.join(current, digest);
  let information;
  try {
    information = await lstat(candidate);
  } catch (error) {
    fail(
      "quarantine_candidate_not_found",
      "The requested quarantine candidate does not exist.",
      { cause: error },
    );
  }
  if (
    !information.isFile() ||
    information.isSymbolicLink() ||
    (information.mode & 0o077) !== 0 ||
    information.size <= 0 ||
    information.size > maximumBytes ||
    (expectedBytes !== undefined && information.size !== expectedBytes)
  ) {
    fail(
      "unsafe_quarantine_object",
      "Quarantine content must be a private, bounded regular file.",
    );
  }
  const resolved = await realpath(candidate);
  if (!isContained(rootRealPath, resolved)) {
    fail(
      "unsafe_quarantine_path",
      "Quarantine content escaped its private root.",
    );
  }
  const bytes = await readFile(resolved);
  if (sha256(bytes) !== digest) {
    fail(
      "quarantine_object_conflict",
      "Quarantine content does not match its content-addressed path.",
    );
  }
  return bytes;
}

/**
 * Read one candidate exclusively by its opaque content-addressed quarantine ID.
 * The result contains no filesystem path and performs no writes.
 *
 * @param {{rootDirectory: string, quarantineId: string}} options
 */
export async function readFilesystemFoundryCandidate({
  rootDirectory,
  quarantineId,
}) {
  if (typeof rootDirectory !== "string" || !path.isAbsolute(rootDirectory)) {
    throw new TypeError("Foundry quarantine rootDirectory must be absolute.");
  }
  const match =
    typeof quarantineId === "string"
      ? quarantineId.match(QUARANTINE_ID_PATTERN)
      : null;
  if (!match) {
    fail(
      "invalid_quarantine_id",
      "Foundry quarantine IDs must contain exactly one record SHA-256 digest.",
    );
  }
  const configuredRoot = path.resolve(rootDirectory);
  let rootInformation;
  try {
    rootInformation = await lstat(configuredRoot);
  } catch (error) {
    fail(
      "quarantine_candidate_not_found",
      "The requested quarantine candidate does not exist.",
      { cause: error },
    );
  }
  if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
    fail(
      "unsafe_quarantine_path",
      "Foundry quarantine root must be a plain directory.",
    );
  }
  assertPrivateDirectory(rootInformation);
  const rootRealPath = await realpath(configuredRoot);
  const recordSha256 = match[1];
  const recordBytes = await readPrivateContentAddressed({
    rootRealPath,
    category: "records",
    digest: recordSha256,
    maximumBytes: MAX_METADATA_BYTES + 1,
  });
  let parsed;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(recordBytes),
    );
  } catch (error) {
    fail(
      "invalid_quarantine_record",
      "Quarantine candidate metadata is not valid UTF-8 JSON.",
      { cause: error },
    );
  }
  const record = defineStoredCandidateMetadata(parsed);
  const canonicalRecordBytes = Buffer.from(`${stableJson(record)}\n`, "utf8");
  if (!recordBytes.equals(canonicalRecordBytes)) {
    fail(
      "invalid_quarantine_record",
      "Quarantine metadata is not in its canonical stored form.",
    );
  }
  const artifactBytes = await readPrivateContentAddressed({
    rootRealPath,
    category: "objects",
    digest: record.artifact.sha256,
    expectedBytes: record.artifact.bytes,
    maximumBytes: Math.min(
      MAX_ARTIFACT_BYTES,
      record.provenance.providerManifest.output.maxBytes,
    ),
  });
  return Object.freeze({
    schemaVersion: 1,
    quarantineId,
    record,
    artifactBytes: Buffer.from(artifactBytes),
  });
}

/**
 * Create a local, private Foundry quarantine adapter. The adapter has no
 * publication method and never returns filesystem paths.
 *
 * @param {{rootDirectory: string}} options
 */
export function createFilesystemFoundryQuarantine({ rootDirectory }) {
  if (typeof rootDirectory !== "string" || !path.isAbsolute(rootDirectory)) {
    throw new TypeError("Foundry quarantine rootDirectory must be absolute.");
  }
  const configuredRoot = path.resolve(rootDirectory);

  return Object.freeze({
    async putCandidate(input) {
      const { artifactBytes, metadata } = definePutCandidateInput(input);
      await mkdir(configuredRoot, { recursive: true, mode: 0o700 });
      const rootInformation = await lstat(configuredRoot);
      if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
        fail(
          "unsafe_quarantine_path",
          "Foundry quarantine root must be a plain directory.",
        );
      }
      assertPrivateDirectory(rootInformation);
      const rootRealPath = await realpath(configuredRoot);
      const artifactSha256 = metadata.artifact.sha256;
      await writeContentAddressed(
        rootRealPath,
        "objects",
        artifactSha256,
        artifactBytes,
      );

      const recordBody = Buffer.from(`${stableJson(metadata)}\n`, "utf8");
      const recordSha256 = sha256(recordBody);
      await writeContentAddressed(
        rootRealPath,
        "records",
        recordSha256,
        recordBody,
      );
      return Object.freeze({
        schemaVersion: 1,
        quarantineId: `foundry-${recordSha256}`,
        sha256: artifactSha256,
        bytes: artifactBytes.length,
      });
    },
  });
}
