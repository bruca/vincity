// @ts-check

const JSON_MEDIA_TYPE = "application/json";
const SHA256_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const MAX_REQUIRED_ARTIFACT_BYTES = 8 * 1024 * 1024;

const REQUIRED_WORLD_ARTIFACTS = Object.freeze([
  Object.freeze({
    id: "semantic-scene",
    mediaType: JSON_MEDIA_TYPE,
    suffix: ".scene.json",
  }),
  Object.freeze({
    id: "navigation-preview",
    mediaType: JSON_MEDIA_TYPE,
    suffix: ".navigation.json",
  }),
  Object.freeze({
    id: "collision",
    mediaType: JSON_MEDIA_TYPE,
    suffix: ".collision.json",
  }),
  Object.freeze({
    id: "world-tile-index",
    mediaType: JSON_MEDIA_TYPE,
    suffix: ".tiles.json",
  }),
]);

function fail(message) {
  throw new Error(message);
}

function requiredDescriptor(manifest, specification) {
  if (!Array.isArray(manifest?.artifacts)) {
    fail("The world manifest artifact catalogue is invalid.");
  }
  const matches = manifest.artifacts.filter(
    (candidate) => candidate?.id === specification.id,
  );
  if (matches.length !== 1) {
    fail(`World pack must declare exactly one ${specification.id} artifact.`);
  }
  const artifact = matches[0];
  const digest =
    typeof artifact?.digest === "string"
      ? artifact.digest.slice("sha256:".length)
      : "";
  const expectedUrl = `objects/${digest}${specification.suffix}`;
  if (
    !artifact ||
    typeof artifact !== "object" ||
    Array.isArray(artifact) ||
    artifact.mediaType !== specification.mediaType ||
    !SHA256_DIGEST_PATTERN.test(artifact.digest || "") ||
    !Number.isSafeInteger(artifact.bytes) ||
    artifact.bytes < 1 ||
    artifact.bytes > MAX_REQUIRED_ARTIFACT_BYTES ||
    artifact.url !== expectedUrl
  ) {
    fail(`The ${specification.id} artifact descriptor is invalid.`);
  }
  return artifact;
}

function resolvedManifestAddress(manifestUrl, baseUrl) {
  if (
    typeof manifestUrl !== "string" ||
    manifestUrl.length === 0 ||
    manifestUrl.length > 2_048 ||
    typeof baseUrl !== "string"
  ) {
    fail("The world manifest URL is invalid.");
  }
  let baseAddress;
  let manifestAddress;
  try {
    baseAddress = new URL(baseUrl);
    manifestAddress = new URL(manifestUrl, baseAddress);
  } catch {
    fail("The world manifest URL is invalid.");
  }
  if (
    !["http:", "https:"].includes(manifestAddress.protocol) ||
    manifestAddress.origin !== baseAddress.origin ||
    manifestAddress.username ||
    manifestAddress.password ||
    manifestAddress.search ||
    manifestAddress.hash ||
    !manifestAddress.pathname.includes("/worlds/") ||
    !manifestAddress.pathname.endsWith("/manifest.json")
  ) {
    fail("Required world artifacts need a same-origin pack manifest.");
  }
  return manifestAddress;
}

function resolvedArtifactAddress(manifestAddress, artifact) {
  let artifactAddress;
  try {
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
    fail(`The ${artifact.id} artifact must use a same-origin pack URL.`);
  }
  return artifactAddress.href;
}

async function readBoundedResponse(response, artifact) {
  if (typeof response?.body?.getReader !== "function") {
    fail(`${artifact.id} did not provide a bounded response stream.`);
  }
  const output = new Uint8Array(artifact.bytes);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (
        !(value instanceof Uint8Array) ||
        value.byteLength > output.length - offset
      ) {
        try {
          await reader.cancel(
            "World artifact exceeded its declared byte size.",
          );
        } catch {
          // The size failure below remains authoritative if cancellation fails.
        }
        fail(`${artifact.id} failed its byte-size check.`);
      }
      output.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== artifact.bytes) {
    fail(`${artifact.id} failed its byte-size check.`);
  }
  return output.buffer;
}

async function sha256(bytes, cryptoImpl) {
  const hash = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function fetchVerifiedArtifact({ artifact, url, fetchImpl, cryptoImpl }) {
  const response = await fetchImpl(url, {
    cache: "force-cache",
    credentials: "same-origin",
    redirect: "error",
  });
  if (!response?.ok) {
    fail(`${artifact.id} returned ${response?.status || 0}.`);
  }
  const bytes = await readBoundedResponse(response, artifact);
  if (artifact.digest !== `sha256:${await sha256(bytes, cryptoImpl)}`) {
    fail(`${artifact.id} failed its SHA-256 check.`);
  }
  return bytes;
}

/**
 * Validate the complete required-artifact set and every URL before issuing any
 * request, then stream each response into its bounded declared allocation.
 */
export async function fetchVerifiedRequiredWorldArtifacts({
  manifest,
  manifestUrl,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  baseUrl = globalThis.location?.href,
}) {
  if (
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function"
  ) {
    fail("Verified world artifact loading is unavailable.");
  }
  const manifestAddress = resolvedManifestAddress(manifestUrl, baseUrl);
  const requests = REQUIRED_WORLD_ARTIFACTS.map((specification) => {
    const artifact = requiredDescriptor(manifest, specification);
    return Object.freeze({
      artifact,
      url: resolvedArtifactAddress(manifestAddress, artifact),
    });
  });
  const bytes = await Promise.all(
    requests.map((request) =>
      fetchVerifiedArtifact({ ...request, fetchImpl, cryptoImpl }),
    ),
  );
  return Object.freeze(
    Object.fromEntries(
      requests.map(({ artifact }, index) => [artifact.id, bytes[index]]),
    ),
  );
}

export const REQUIRED_WORLD_ARTIFACT_LIMITS = Object.freeze({
  maximumBytes: MAX_REQUIRED_ARTIFACT_BYTES,
  ids: Object.freeze(REQUIRED_WORLD_ARTIFACTS.map(({ id }) => id)),
});
