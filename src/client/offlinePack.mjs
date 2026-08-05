import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";

const CACHE_PREFIX = "vincity-world-pack-v1";
const READY_MARKER_PATH = "/.vincity/offline-pack-ready-v1";
const MAX_ARTIFACTS = 512;
const MAX_PACK_BYTES = 64 * 1024 * 1024;
const ARTIFACT_BATCH_SIZE = 16;
const COMPATIBILITY_RENDER_ARTIFACT_ID = "render-glb";
const STREAMED_RENDER_ARTIFACT_PREFIX = "render-street-lod0-";
const IDENTIFIER_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_PATTERN = /^sha256:([a-f0-9]{64})$/;

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function validatedManifest(input, manifestUrl) {
  let manifest;
  try {
    manifest = cloneJson(input, "offline world manifest");
  } catch {
    fail(
      "invalid_offline_manifest",
      "The offline world manifest must contain finite JSON values.",
    );
  }
  if (
    manifest?.schemaVersion !== 1 ||
    !IDENTIFIER_PATTERN.test(manifest.releaseId || "") ||
    !IDENTIFIER_PATTERN.test(manifest.packId || "") ||
    !Array.isArray(manifest.artifacts) ||
    manifest.artifacts.length === 0 ||
    manifest.artifacts.length > MAX_ARTIFACTS
  ) {
    fail(
      "invalid_offline_manifest",
      "The offline world manifest is unsupported or exceeds its artifact limit.",
    );
  }

  const manifestAddress = new URL(manifestUrl);
  const packRoot = new URL("./", manifestAddress);
  const seenIds = new Set();
  const seenUrls = new Set();
  let declaredBytes = 0;
  const declaredArtifacts = manifest.artifacts.map((artifact) => {
    const digestMatch = SHA256_PATTERN.exec(artifact?.digest || "");
    if (
      typeof artifact?.id !== "string" ||
      !IDENTIFIER_PATTERN.test(artifact.id) ||
      seenIds.has(artifact.id) ||
      typeof artifact.url !== "string" ||
      !Number.isSafeInteger(artifact.bytes) ||
      artifact.bytes <= 0 ||
      !digestMatch
    ) {
      fail(
        "invalid_offline_manifest",
        "Every offline artifact needs a unique ID, safe URL, size, and SHA-256 digest.",
      );
    }
    const url = new URL(artifact.url, manifestAddress);
    if (
      url.origin !== manifestAddress.origin ||
      !url.pathname.startsWith(packRoot.pathname) ||
      !url.pathname.includes("/objects/") ||
      seenUrls.has(url.href)
    ) {
      fail(
        "unsafe_offline_artifact_url",
        "Offline artifacts must be unique same-origin objects inside the selected world pack.",
      );
    }
    seenIds.add(artifact.id);
    seenUrls.add(url.href);
    declaredBytes += artifact.bytes;
    if (
      !Number.isSafeInteger(declaredBytes) ||
      declaredBytes > MAX_PACK_BYTES
    ) {
      fail(
        "offline_pack_budget_exceeded",
        `Offline packs may contain at most ${MAX_PACK_BYTES} bytes.`,
      );
    }
    return {
      id: artifact.id,
      url: url.href,
      bytes: artifact.bytes,
      digest: digestMatch[1],
    };
  });
  const hasStreamedRenderTiles = declaredArtifacts.some(({ id }) =>
    id.startsWith(STREAMED_RENDER_ARTIFACT_PREFIX),
  );
  const artifacts = hasStreamedRenderTiles
    ? declaredArtifacts.filter(
        ({ id }) => id !== COMPATIBILITY_RENDER_ARTIFACT_ID,
      )
    : declaredArtifacts;
  const totalBytes = artifacts.reduce(
    (total, artifact) => total + artifact.bytes,
    0,
  );

  return deepFreeze({
    manifest,
    manifestUrl: manifestAddress.href,
    packKey: `${manifest.releaseId}:${manifest.packId}`,
    artifacts,
    totalBytes,
  });
}

async function sha256Hex(bytes, cryptoImpl) {
  const digest = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function randomCacheToken(cryptoImpl) {
  const bytes = new Uint8Array(12);
  cryptoImpl.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isOwnedPackCache(cacheName, releaseId, packId) {
  return (
    typeof cacheName === "string" &&
    cacheName.startsWith(`${CACHE_PREFIX}-${releaseId}-${packId}-`)
  );
}

function requirePort(value, method, code) {
  if (!value || typeof value[method] !== "function") {
    fail(code, `Offline pack support requires ${method}().`);
  }
}

export function createOfflinePackInstaller({
  fetchImpl,
  cacheStorage,
  metadataStore,
  cryptoImpl,
  now = () => new Date().toISOString(),
}) {
  if (typeof fetchImpl !== "function" || typeof now !== "function") {
    fail(
      "offline_pack_unavailable",
      "Offline pack support requires fetch and clock adapters.",
    );
  }
  requirePort(cacheStorage, "open", "offline_pack_unavailable");
  requirePort(cacheStorage, "delete", "offline_pack_unavailable");
  requirePort(metadataStore, "get", "offline_pack_unavailable");
  requirePort(metadataStore, "put", "offline_pack_unavailable");
  if (
    !cryptoImpl?.subtle?.digest ||
    typeof cryptoImpl.getRandomValues !== "function"
  ) {
    fail(
      "offline_pack_unavailable",
      "Offline pack support requires Web Crypto SHA-256 and secure randomness.",
    );
  }

  return Object.freeze({
    async install(manifestUrl, onProgress = () => {}) {
      if (typeof onProgress !== "function") {
        fail(
          "invalid_offline_progress_callback",
          "Offline progress must be a function.",
        );
      }
      let response;
      try {
        response = await fetchImpl(manifestUrl, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
      } catch {
        fail(
          "offline_manifest_unavailable",
          "The world manifest could not be downloaded.",
        );
      }
      if (!response?.ok) {
        fail(
          "offline_manifest_unavailable",
          `The world manifest returned HTTP ${response?.status || 0}.`,
        );
      }

      const manifestBytes = await response.arrayBuffer();
      let manifest;
      try {
        manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
      } catch {
        fail(
          "invalid_offline_manifest",
          "The offline world manifest is not valid JSON.",
        );
      }
      const resolvedManifestUrl = response.url
        ? new URL(response.url).href
        : new URL(manifestUrl).href;
      const pack = validatedManifest(manifest, resolvedManifestUrl);
      const manifestDigest = await sha256Hex(manifestBytes, cryptoImpl);
      // Every attempt receives a candidate cache. A failed reinstall must never
      // mutate or delete the cache named by the last committed metadata record.
      const cacheName = `${CACHE_PREFIX}-${pack.manifest.releaseId}-${pack.manifest.packId}-${manifestDigest.slice(0, 16)}-${randomCacheToken(cryptoImpl)}`;
      const previous = await metadataStore.get(pack.packKey);
      const cache = await cacheStorage.open(cacheName);

      try {
        await cache.put(
          pack.manifestUrl,
          new Response(manifestBytes, {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
        let downloadedBytes = 0;
        onProgress(
          deepFreeze({
            completed: 0,
            total: pack.artifacts.length,
            downloadedBytes,
            totalBytes: pack.totalBytes,
          }),
        );
        let completed = 0;
        for (
          let offset = 0;
          offset < pack.artifacts.length;
          offset += ARTIFACT_BATCH_SIZE
        ) {
          const batch = pack.artifacts.slice(
            offset,
            offset + ARTIFACT_BATCH_SIZE,
          );
          const verified = await Promise.allSettled(
            batch.map(async (artifact) => {
              let artifactResponse;
              try {
                artifactResponse = await fetchImpl(artifact.url, {
                  cache: "no-store",
                });
              } catch {
                fail(
                  "offline_artifact_unavailable",
                  `${artifact.id} could not be downloaded.`,
                );
              }
              if (!artifactResponse?.ok) {
                fail(
                  "offline_artifact_unavailable",
                  `${artifact.id} returned HTTP ${artifactResponse?.status || 0}.`,
                );
              }
              const bytes = await artifactResponse.arrayBuffer();
              if (bytes.byteLength !== artifact.bytes) {
                fail(
                  "offline_artifact_integrity_failed",
                  `${artifact.id} failed its byte-size check.`,
                );
              }
              const digest = await sha256Hex(bytes, cryptoImpl);
              if (digest !== artifact.digest) {
                fail(
                  "offline_artifact_integrity_failed",
                  `${artifact.id} failed its SHA-256 check.`,
                );
              }
              return { artifact, bytes };
            }),
          );
          const failure = verified.find(
            (result) => result.status === "rejected",
          );
          if (failure) throw failure.reason;
          const stored = await Promise.allSettled(
            verified.map(async (result) => {
              if (result.status !== "fulfilled") return;
              await cache.put(
                result.value.artifact.url,
                new Response(result.value.bytes, { status: 200 }),
              );
              downloadedBytes += result.value.bytes.byteLength;
              completed += 1;
              onProgress(
                deepFreeze({
                  completed,
                  total: pack.artifacts.length,
                  downloadedBytes,
                  totalBytes: pack.totalBytes,
                }),
              );
            }),
          );
          const storageFailure = stored.find(
            (result) => result.status === "rejected",
          );
          if (storageFailure) throw storageFailure.reason;
        }

        const installedAt = now();
        if (
          typeof installedAt !== "string" ||
          !/^\d{4}-\d{2}-\d{2}T/.test(installedAt)
        ) {
          fail(
            "invalid_offline_install_time",
            "The offline pack clock returned an invalid timestamp.",
          );
        }
        const metadata = deepFreeze({
          schemaVersion: 1,
          id: pack.packKey,
          releaseId: pack.manifest.releaseId,
          packId: pack.manifest.packId,
          manifestUrl: pack.manifestUrl,
          manifestSha256: manifestDigest,
          cacheName,
          installedAt,
          artifactCount: pack.artifacts.length,
          bytes: pack.totalBytes,
        });
        await cache.put(
          new URL(READY_MARKER_PATH, pack.manifestUrl).href,
          new Response(
            JSON.stringify({
              schemaVersion: 1,
              cacheName,
              manifestSha256: manifestDigest,
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
        );
        await metadataStore.put(metadata);
        // Cleanup is deliberately outside the commit rollback path. Once the
        // IndexedDB transaction commits, metadata must continue to point at the
        // complete candidate even if deleting an older cache is unavailable.
        if (
          isOwnedPackCache(
            previous?.cacheName,
            pack.manifest.releaseId,
            pack.manifest.packId,
          ) &&
          previous.cacheName !== cacheName
        ) {
          try {
            await cacheStorage.delete(previous.cacheName);
          } catch {
            // A later install or browser storage cleanup can collect it safely.
          }
        }
        return metadata;
      } catch (error) {
        try {
          await cacheStorage.delete(cacheName);
        } catch {
          // Preserve the original download, integrity, quota, or commit error.
        }
        throw error;
      }
    },
  });
}

export function createIndexedDbOfflinePackStore(indexedDb) {
  if (!indexedDb || typeof indexedDb.open !== "function") {
    fail(
      "offline_pack_unavailable",
      "Offline pack metadata requires IndexedDB.",
    );
  }
  const databasePromise = new Promise((resolve, reject) => {
    const request = indexedDb.open("vincity-offline-packs", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("packs")) {
        database.createObjectStore("packs", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("The offline pack database upgrade is blocked."));
  });

  async function transact(mode, operation) {
    const database = await databasePromise;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("packs", mode);
      let result = null;
      let request;
      try {
        request = operation(transaction.objectStore("packs"));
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
    get(id) {
      return transact("readonly", (store) => store.get(id));
    },
    put(metadata) {
      return transact("readwrite", (store) => store.put(metadata));
    },
  });
}

export const OFFLINE_PACK_LIMITS = deepFreeze({
  cachePrefix: CACHE_PREFIX,
  readyMarkerPath: READY_MARKER_PATH,
  maxArtifacts: MAX_ARTIFACTS,
  maxBytes: MAX_PACK_BYTES,
  artifactBatchSize: ARTIFACT_BATCH_SIZE,
  compatibilityRenderArtifactId: COMPATIBILITY_RENDER_ARTIFACT_ID,
});
