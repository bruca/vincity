import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import "@babylonjs/loaders/glTF/index.js";

const GLB_MEDIA_TYPE = "model/gltf-binary";
const BUILDING_PRESENTATION_MEDIA_TYPE =
  "application/vnd.vincity.building-presentation+json";
const BUILDING_PRESENTATION_KIND = "canonical-building-presentation-input";
const BUILDING_PRESENTATION_OWNERSHIP_RULE =
  "geometry-vertex-mean-half-open-tile-v1";
const SHA256_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const MAX_PRODUCT_ID_LENGTH = 180;

function normalizedError(error) {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error) return new Error(error);
  return new Error("A render tile failed to load.");
}

function finiteOrigin(origin) {
  return (
    origin?.crs === "EPSG:32649" &&
    Number.isFinite(origin.eastingM) &&
    Number.isFinite(origin.northingM)
  );
}

function requirePositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive safe integer.`);
  }
  return value;
}

function sha256Hex(bytes, cryptoImpl) {
  return cryptoImpl.subtle
    .digest("SHA-256", bytes)
    .then((hash) =>
      [...new Uint8Array(hash)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join(""),
    );
}

function resolvedArtifactUrl(manifestUrl, artifact, baseUrl) {
  let manifestAddress;
  let artifactAddress;
  try {
    manifestAddress = new URL(manifestUrl, baseUrl);
    artifactAddress = new URL(artifact.url, manifestAddress);
  } catch {
    throw new Error(`${artifact.id} has an invalid artifact URL.`);
  }
  if (
    !["http:", "https:"].includes(artifactAddress.protocol) ||
    artifactAddress.origin !== manifestAddress.origin
  ) {
    throw new Error(`${artifact.id} must use a same-origin HTTP asset URL.`);
  }
  return artifactAddress.href;
}

function validatedArtifact(artifact) {
  if (
    !artifact ||
    typeof artifact !== "object" ||
    Array.isArray(artifact) ||
    typeof artifact.id !== "string" ||
    artifact.id.length === 0 ||
    artifact.id.length > MAX_PRODUCT_ID_LENGTH ||
    artifact.mediaType !== GLB_MEDIA_TYPE ||
    !Number.isSafeInteger(artifact.bytes) ||
    artifact.bytes < 1 ||
    !SHA256_DIGEST_PATTERN.test(artifact.digest || "") ||
    typeof artifact.url !== "string" ||
    artifact.url.length === 0
  ) {
    throw new Error("The render tile artifact descriptor is invalid.");
  }
  return artifact;
}

function validatedBuildingPresentation(input) {
  if (input === undefined) return null;
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    input.productKind !== BUILDING_PRESENTATION_KIND ||
    typeof input.artifactId !== "string" ||
    input.artifactId !== input.artifact?.id ||
    input.artifact?.mediaType !== BUILDING_PRESENTATION_MEDIA_TYPE ||
    !Number.isSafeInteger(input.canonicalFeatureCount) ||
    input.canonicalFeatureCount < 0 ||
    input.canonicalFeatureCount > 4_096 ||
    !Number.isSafeInteger(input.placementCount) ||
    input.placementCount < input.canonicalFeatureCount ||
    input.placementCount > 4_096 ||
    input.ownershipRule !== BUILDING_PRESENTATION_OWNERSHIP_RULE ||
    !Number.isSafeInteger(input.artifact?.bytes) ||
    input.artifact.bytes < 1 ||
    !SHA256_DIGEST_PATTERN.test(input.artifact?.digest || "") ||
    typeof input.artifact?.url !== "string" ||
    input.artifact.url.length === 0
  ) {
    throw new Error("The selected building-presentation product is invalid.");
  }
  return {
    productKind: input.productKind,
    artifactId: input.artifactId,
    artifact: input.artifact,
    canonicalFeatureCount: input.canonicalFeatureCount,
    placementCount: input.placementCount,
    ownershipRule: input.ownershipRule,
  };
}

/**
 * Downloads and verifies one immutable render-tile artifact before Babylon
 * parses any of its untrusted bytes.
 */
export async function fetchVerifiedRenderTileArtifact({
  manifestUrl,
  artifact: inputArtifact,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  baseUrl = globalThis.location?.href,
}) {
  const artifact = validatedArtifact(inputArtifact);
  if (
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function" ||
    typeof baseUrl !== "string"
  ) {
    throw new Error("Verified render-tile loading is unavailable.");
  }
  const response = await fetchImpl(
    resolvedArtifactUrl(manifestUrl, artifact, baseUrl),
    { cache: "force-cache" },
  );
  if (!response?.ok || typeof response.arrayBuffer !== "function") {
    throw new Error(`${artifact.id} returned ${response?.status || 0}.`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== artifact.bytes) {
    throw new Error(`${artifact.id} failed its byte-size check.`);
  }
  const digest = await sha256Hex(bytes, cryptoImpl);
  if (artifact.digest !== `sha256:${digest}`) {
    throw new Error(`${artifact.id} failed its SHA-256 check.`);
  }
  return bytes;
}

function selectedProduct(input) {
  const product = input?.product ?? input;
  const artifact = input?.artifact;
  const residencyKey = input?.residencyKey;
  const tileId = input?.tileId;
  if (
    !product ||
    typeof product !== "object" ||
    Array.isArray(product) ||
    typeof residencyKey !== "string" ||
    residencyKey.length === 0 ||
    residencyKey.length > MAX_PRODUCT_ID_LENGTH ||
    typeof tileId !== "string" ||
    tileId.length === 0 ||
    tileId.length > MAX_PRODUCT_ID_LENGTH ||
    residencyKey !== `${tileId}/${product.productKey}` ||
    product.role !== "render" ||
    product.lodId !== "street-lod0" ||
    typeof product.artifactId !== "string" ||
    product.artifactId !== artifact?.id ||
    !finiteOrigin(product.localOrigin) ||
    !Number.isSafeInteger(product.estimatedDecodedBytes) ||
    product.estimatedDecodedBytes < 1 ||
    !Number.isSafeInteger(product.estimatedGpuBytes) ||
    product.estimatedGpuBytes < 1
  ) {
    throw new Error("The selected render-tile product is invalid.");
  }
  validatedArtifact(artifact);
  const buildingPresentation = validatedBuildingPresentation(
    product.buildingPresentation,
  );
  return {
    residencyKey,
    tileId,
    productKey: product.productKey,
    lodId: product.lodId,
    artifact,
    localOrigin: product.localOrigin,
    estimatedDecodedBytes: product.estimatedDecodedBytes,
    estimatedGpuBytes: product.estimatedGpuBytes,
    ...(buildingPresentation ? { buildingPresentation } : {}),
  };
}

function productSignature(product) {
  return [
    product.residencyKey,
    product.artifact.id,
    product.artifact.digest,
    product.buildingPresentation?.artifact.id ?? "no-building-presentation",
    product.buildingPresentation?.artifact.digest ??
      "no-building-presentation-digest",
    product.localOrigin.eastingM,
    product.localOrigin.northingM,
  ].join("|");
}

function unparentContainer(container, presentationRoot) {
  if (!presentationRoot) return;
  for (const root of container?.rootNodes ?? []) {
    if (root.parent === presentationRoot) root.parent = null;
  }
}

function disposeContainer(
  container,
  presentationRoot = null,
  releaseConfigured = null,
) {
  try {
    releaseConfigured?.();
  } catch (error) {
    console.error("Vincity render-tile presentation cleanup failed.", error);
  }
  unparentContainer(container, presentationRoot);
  try {
    container?.removeAllFromScene?.();
  } finally {
    container?.dispose?.();
  }
}

function positionContainer(container, localOrigin, releaseOrigin) {
  const offsetX = localOrigin.eastingM - releaseOrigin.eastingM;
  const offsetZ = releaseOrigin.northingM - localOrigin.northingM;
  for (const root of container.rootNodes ?? []) {
    if (
      !root?.position ||
      !Number.isFinite(root.position.x) ||
      !Number.isFinite(root.position.z)
    ) {
      throw new Error("A render tile root has no finite local position.");
    }
    root.position.x += offsetX;
    root.position.z += offsetZ;
  }
}

function parentContainer(container, presentationRoot) {
  if (!presentationRoot) return;
  for (const root of container.rootNodes ?? []) root.parent = presentationRoot;
}

function defaultContainerLoader(bytes, scene, product) {
  return LoadAssetContainerAsync(new Uint8Array(bytes), scene, {
    pluginExtension: ".glb",
    name: product.artifact.id,
  });
}

/**
 * Owns verified Babylon render-tile containers. Selection and LRU planning stay
 * renderer neutral; this adapter only realizes one bounded desired product set.
 */
export function createBabylonRenderTileStreamer({
  scene,
  manifest,
  manifestUrl,
  maxConcurrent = 3,
  maxResident = 12,
  fetchArtifact = (product) =>
    fetchVerifiedRenderTileArtifact({
      manifestUrl,
      artifact: product.artifact,
    }),
  loadContainer = defaultContainerLoader,
  configureContainer = () => {},
  presentationRoot = null,
  onChange = () => {},
}) {
  if (!scene || !finiteOrigin(manifest?.coordinateSystem?.origin)) {
    throw new Error(
      "Babylon render-tile streaming needs a scene and UTM origin.",
    );
  }
  if (
    typeof manifestUrl !== "string" ||
    typeof fetchArtifact !== "function" ||
    typeof loadContainer !== "function" ||
    typeof configureContainer !== "function" ||
    typeof onChange !== "function" ||
    (presentationRoot !== null && typeof presentationRoot !== "object")
  ) {
    throw new Error("Babylon render-tile streaming ports are invalid.");
  }
  requirePositiveInteger(maxConcurrent, "maxConcurrent");
  requirePositiveInteger(maxResident, "maxResident");

  const releaseOrigin = manifest.coordinateSystem.origin;
  const resident = new Map();
  const requests = new Map();
  const queue = [];
  let desired = new Map();
  let generation = 0;
  let accessSequence = 0;
  let eventSequence = 0;
  let activeLoads = 0;
  let errorCount = 0;
  const failures = new Map();
  let disposed = false;

  function snapshot() {
    const residentProducts = [...resident.values()]
      .map(({ product }) => ({
        residencyKey: product.residencyKey,
        tileId: product.tileId,
        lodId: product.lodId,
      }))
      .sort((left, right) =>
        left.residencyKey.localeCompare(right.residencyKey),
      );
    const lastError = [...failures.values()].at(-1) ?? null;
    return Object.freeze({
      schemaVersion: 1,
      sequence: eventSequence,
      generation,
      state: disposed
        ? "disposed"
        : requests.size > 0
          ? "loading"
          : resident.size > 0
            ? failures.size > 0
              ? "degraded"
              : "ready"
            : failures.size > 0
              ? "error"
              : "empty",
      residentCount: resident.size,
      pendingCount: requests.size,
      activeLoadCount: activeLoads,
      errorCount,
      lastError,
      residentProducts,
      residentTileIds: [
        ...new Set(residentProducts.map(({ tileId }) => tileId)),
      ],
      activeLodIds: [...new Set(residentProducts.map(({ lodId }) => lodId))],
    });
  }

  function emit() {
    eventSequence += 1;
    try {
      onChange(snapshot());
    } catch (error) {
      console.error("Vincity render-tile status callback failed.", error);
    }
  }

  function evict(residencyKey) {
    const entry = resident.get(residencyKey);
    if (!entry) return false;
    resident.delete(residencyKey);
    disposeContainer(
      entry.container,
      presentationRoot,
      entry.releaseConfigured,
    );
    return true;
  }

  function trimResidency() {
    const selectionReady = [...desired.keys()].every((residencyKey) =>
      resident.has(residencyKey),
    );
    let candidates = [...resident.entries()]
      .filter(([residencyKey]) => !desired.has(residencyKey))
      .sort(
        ([leftKey, left], [rightKey, right]) =>
          left.lastAccess - right.lastAccess || leftKey.localeCompare(rightKey),
      );
    if (selectionReady) {
      for (const [residencyKey] of candidates) evict(residencyKey);
      candidates = [];
    }
    while (resident.size > maxResident && candidates.length > 0) {
      evict(candidates.shift()[0]);
    }
  }

  function completeRequest(entry, result) {
    requests.delete(entry.product.residencyKey);
    entry.resolve(result);
  }

  async function loadRequest(entry) {
    activeLoads += 1;
    emit();
    let container = null;
    let releaseConfigured = null;
    try {
      const bytes = await fetchArtifact(entry.product);
      if (disposed || !desired.has(entry.product.residencyKey)) {
        completeRequest(entry, { status: "stale" });
        return;
      }
      container = await loadContainer(bytes, scene, entry.product);
      if (disposed || !desired.has(entry.product.residencyKey)) {
        disposeContainer(container);
        container = null;
        completeRequest(entry, { status: "stale" });
        return;
      }
      positionContainer(container, entry.product.localOrigin, releaseOrigin);
      const configured = await configureContainer(container, entry.product);
      if (typeof configured === "function") releaseConfigured = configured;
      if (disposed || !desired.has(entry.product.residencyKey)) {
        disposeContainer(container, null, releaseConfigured);
        container = null;
        releaseConfigured = null;
        completeRequest(entry, { status: "stale" });
        return;
      }
      container.addAllToScene();
      parentContainer(container, presentationRoot);
      accessSequence += 1;
      resident.set(entry.product.residencyKey, {
        container,
        product: entry.product,
        signature: entry.signature,
        lastAccess: accessSequence,
        releaseConfigured,
      });
      container = null;
      releaseConfigured = null;
      failures.delete(entry.product.residencyKey);
      trimResidency();
      completeRequest(entry, { status: "loaded" });
    } catch (caught) {
      if (container) {
        disposeContainer(container, presentationRoot, releaseConfigured);
      }
      const error = normalizedError(caught);
      errorCount += 1;
      failures.set(
        entry.product.residencyKey,
        Object.freeze({
          residencyKey: entry.product.residencyKey,
          tileId: entry.product.tileId,
          message: error.message,
        }),
      );
      completeRequest(entry, { status: "failed", error });
    } finally {
      activeLoads -= 1;
      emit();
      pump();
    }
  }

  function pump() {
    while (!disposed && activeLoads < maxConcurrent && queue.length > 0) {
      const entry = queue.shift();
      if (!desired.has(entry.product.residencyKey)) {
        completeRequest(entry, { status: "stale" });
        continue;
      }
      void loadRequest(entry);
    }
  }

  function request(product) {
    const signature = productSignature(product);
    const current = resident.get(product.residencyKey);
    if (current) {
      if (current.signature !== signature) {
        throw new Error(
          `Conflicting metadata for resident product ${product.residencyKey}.`,
        );
      }
      accessSequence += 1;
      current.lastAccess = accessSequence;
      return Promise.resolve({ status: "resident" });
    }
    const pending = requests.get(product.residencyKey);
    if (pending) {
      if (pending.signature !== signature) {
        throw new Error(
          `Conflicting metadata for pending product ${product.residencyKey}.`,
        );
      }
      return pending.promise;
    }
    let resolve;
    const promise = new Promise((settle) => {
      resolve = settle;
    });
    const entry = { product, signature, promise, resolve };
    requests.set(product.residencyKey, entry);
    queue.push(entry);
    return promise;
  }

  return Object.freeze({
    getSnapshot: snapshot,
    async setDesiredProducts(inputProducts) {
      if (disposed) throw new Error("The render-tile streamer is disposed.");
      if (!Array.isArray(inputProducts) || inputProducts.length === 0) {
        throw new Error("At least one desired render tile is required.");
      }
      if (inputProducts.length > maxResident) {
        throw new Error(
          "The desired render-tile set exceeds residency limits.",
        );
      }
      const products = inputProducts.map(selectedProduct);
      const nextDesired = new Map();
      for (const product of products) {
        if (nextDesired.has(product.residencyKey)) {
          throw new Error(`Duplicate desired product ${product.residencyKey}.`);
        }
        nextDesired.set(product.residencyKey, product);
      }
      generation += 1;
      desired = nextDesired;
      for (const residencyKey of [...failures.keys()]) {
        if (!desired.has(residencyKey)) failures.delete(residencyKey);
      }
      const outcomes = products.map(request);
      emit();
      pump();
      await Promise.all(outcomes);
      trimResidency();
      emit();
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      desired.clear();
      for (const entry of queue.splice(0)) {
        if (requests.has(entry.product.residencyKey)) {
          completeRequest(entry, { status: "stale" });
        }
      }
      for (const residencyKey of [...resident.keys()]) evict(residencyKey);
      emit();
      return snapshot();
    },
  });
}
