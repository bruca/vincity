// @ts-check

const REGISTRY_MEDIA_TYPE = "application/json";
const GLB_MEDIA_TYPE = "model/gltf-binary";
const PNG_MEDIA_TYPE = "image/png";
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const NAMESPACE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ASSET_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REGISTRY_ID_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const PATH_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;
const SUPPORTED_MEDIA_TYPES = Object.freeze({
  [GLB_MEDIA_TYPE]: ".glb",
  [PNG_MEDIA_TYPE]: ".png",
});
const MAX_REGISTRIES = 16;
const MAX_REGISTRY_BYTES = 256 * 1024;
const MAX_TOTAL_REGISTRY_BYTES = 2 * 1024 * 1024;
const MAX_ASSETS_PER_REGISTRY = 512;
const MAX_TOTAL_ASSETS = 2_048;
const MAX_ASSET_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_ASSET_BYTES = 256 * 1024 * 1024;

export const KENNEY_ASSET_ID_CONVENTION = "namespace:sourceAssetId";

/**
 * Runtime registry declarations are source-controlled trust anchors. Adding a
 * kit requires pinning the exact registry bytes here; reaching a same-origin
 * JSON file is not, by itself, admission to the catalogue.
 */
export const PINNED_KENNEY_REGISTRIES = deepFreeze([
  {
    namespace: "starter",
    rootPath: "./vendor/kenney/starter-kit-city-builder/",
    registryPath: "asset-registry.json",
    registryId:
      "kenney-starter-kit-city-builder-4535092b740b378b700efd9df9e27a631815b84a",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 10_971,
    sha256: "d47f5a224543199fe89727723382a736b1d61736b4130a8baaa3ebf6a7bbbc59",
  },
  {
    namespace: "commercial",
    rootPath: "./vendor/kenney/city-kit-commercial/",
    registryPath: "asset-registry.json",
    registryId: "kenney-city-kit-commercial-2.1-f8b09b081c2bb88b",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 10_862,
    sha256: "b6b617a37e99bab5e97340acde3eb88027b9ec31c61e30c71f5328ddf1284a39",
  },
  {
    namespace: "industrial",
    rootPath: "./vendor/kenney/city-kit-industrial/",
    registryPath: "asset-registry.json",
    registryId: "kenney-city-kit-industrial-1.0-99a09ff148056678",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 8_826,
    sha256: "2079cd3528e85f3ecdd6f09a3784146440a8b04a6cc10f5023cd6f3ae226494f",
  },
  {
    namespace: "suburban",
    rootPath: "./vendor/kenney/city-kit-suburban/",
    registryPath: "asset-registry.json",
    registryId: "kenney-city-kit-suburban-2.0-5869c35cf30b",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 6_346,
    sha256: "cd3c32a8bfe525dbc3a9a42e0a2abe7954f5f70a9bad4c64be53c7e68fe6542e",
  },
  {
    namespace: "roads",
    rootPath: "./vendor/kenney/city-kit-roads/",
    registryPath: "asset-registry.json",
    registryId: "kenney-city-kit-roads-2.0-2c1644a293a8",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 7_182,
    sha256: "327d290d1812415578d0e65e55b368b30e9627577ad59aeb507da3d653792881",
  },
  {
    namespace: "cars",
    rootPath: "./vendor/kenney/car-kit/",
    registryPath: "asset-registry.json",
    registryId: "kenney-car-kit-3.1-fac7dacac5c7",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 21_830,
    sha256: "56fdcf9bd2597108f63deed512a17beaaf397178afedd1e75063781716fbe2d1",
  },
  {
    namespace: "modular",
    rootPath: "./vendor/kenney/modular-buildings/",
    registryPath: "asset-registry.json",
    registryId: "kenney-modular-buildings-2.1-47e1614686b4",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 7_115,
    sha256: "486151a8b1a2b8b94771ab406432ba9ff8da914a595c26d9f60961b79fb3a577",
  },
  {
    namespace: "retro",
    rootPath: "./vendor/kenney/retro-urban-kit/",
    registryPath: "asset-registry.json",
    registryId: "kenney-retro-urban-kit-2.0-19201cbcb0d9",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 16_198,
    sha256: "708a35d9f2cbf411d3b0ac7b0d71b463669d6c21bef546e8a0a6c45aa55a81c3",
  },
  {
    namespace: "nature",
    rootPath: "./vendor/kenney/nature-kit/",
    registryPath: "asset-registry.json",
    registryId: "kenney-nature-kit-fa7974a0d342",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 11_577,
    sha256: "d97a85d096f618c3f71b7aca27a3c77349901e9f1ccdf32a4541303cac2cd5e1",
  },
  {
    namespace: "skybox",
    rootPath: "./vendor/kenney/skyboxes/",
    registryPath: "asset-registry.json",
    registryId: "kenney-skyboxes-1.0-ff339713105f",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 2_378,
    sha256: "8c859ea96c60f6be8899e3f9521790a41de177b20258020cc870ea34a9014f1c",
  },
  {
    namespace: "pets",
    rootPath: "./vendor/kenney/cube-pets/",
    registryPath: "asset-registry.json",
    registryId: "kenney-cube-pets-2.0-b3bdc99a2ec9",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 3_907,
    sha256: "3d1351282194a247d3e424890d9b11ca34af4ef1ab538e1f1822430c47f2a2f9",
  },
  {
    namespace: "characters",
    rootPath: "./vendor/kenney/mini-characters/",
    registryPath: "asset-registry.json",
    registryId: "kenney-mini-characters-1.0-9e1d48e6d7b8",
    mediaType: REGISTRY_MEDIA_TYPE,
    bytes: 4_087,
    sha256: "0496d7599547533fc60f7ccbb276a8b7ec4c3b5b9cded48e377d9ab9ce0d4c8d",
  },
]);

function fail(message) {
  throw new Error(message);
}

class KenneyRegistryIntegrityError extends Error {}

function integrityFail(message) {
  throw new KenneyRegistryIntegrityError(message);
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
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

function safeRelativePath(value, label, { directory = false } = {}) {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 512 ||
    value.includes("\\") ||
    value.includes("%") ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes(":") ||
    value.startsWith("/") ||
    (directory && !value.endsWith("/")) ||
    (!directory && value.endsWith("/"))
  ) {
    fail(`${label} is not a safe relative path.`);
  }
  const candidate = value.startsWith("./") ? value.slice(2) : value;
  const path = directory ? candidate.slice(0, -1) : candidate;
  const segments = path.split("/");
  if (
    segments.length === 0 ||
    segments.some(
      (segment) =>
        segment === "." ||
        segment === ".." ||
        !PATH_SEGMENT_PATTERN.test(segment),
    )
  ) {
    fail(`${label} is not a safe relative path.`);
  }
  return value;
}

function applicationAddress(baseUrl) {
  let address;
  try {
    address = new URL(baseUrl);
  } catch {
    fail("The Kenney catalogue base URL is invalid.");
  }
  if (
    !["http:", "https:"].includes(address.protocol) ||
    address.username ||
    address.password
  ) {
    fail("The Kenney catalogue requires a credential-free HTTP base URL.");
  }
  return address;
}

function resolvedSameOriginUrl(path, parentAddress, applicationOrigin, label) {
  let address;
  try {
    address = new URL(path, parentAddress);
  } catch {
    fail(`${label} URL is invalid.`);
  }
  if (
    !["http:", "https:"].includes(address.protocol) ||
    address.origin !== applicationOrigin ||
    address.username ||
    address.password ||
    address.search ||
    address.hash
  ) {
    fail(`${label} must use a same-origin HTTP URL.`);
  }
  return address;
}

function validateDeclarations(inputDeclarations, baseUrl) {
  if (
    !Array.isArray(inputDeclarations) ||
    inputDeclarations.length < 1 ||
    inputDeclarations.length > MAX_REGISTRIES
  ) {
    fail("The pinned Kenney registry list is invalid or too large.");
  }
  const application = applicationAddress(baseUrl);
  const namespaces = new Set();
  const registryIds = new Set();
  const roots = new Set();
  let totalBytes = 0;
  const declarations = [];

  for (const input of inputDeclarations) {
    const declaration = exactObject(
      input,
      [
        "namespace",
        "rootPath",
        "registryPath",
        "registryId",
        "mediaType",
        "bytes",
        "sha256",
      ],
      "A pinned Kenney registry declaration",
    );
    if (
      typeof declaration.namespace !== "string" ||
      !NAMESPACE_PATTERN.test(declaration.namespace) ||
      namespaces.has(declaration.namespace)
    ) {
      fail("A pinned Kenney registry namespace is invalid or duplicated.");
    }
    if (
      typeof declaration.registryId !== "string" ||
      declaration.registryId.length > 160 ||
      !REGISTRY_ID_PATTERN.test(declaration.registryId) ||
      registryIds.has(declaration.registryId)
    ) {
      fail("A pinned Kenney registry ID is invalid or duplicated.");
    }
    safeRelativePath(declaration.rootPath, "A Kenney kit root", {
      directory: true,
    });
    safeRelativePath(declaration.registryPath, "A Kenney registry path");
    if (
      declaration.mediaType !== REGISTRY_MEDIA_TYPE ||
      !Number.isSafeInteger(declaration.bytes) ||
      declaration.bytes < 2 ||
      declaration.bytes > MAX_REGISTRY_BYTES ||
      typeof declaration.sha256 !== "string" ||
      !SHA256_PATTERN.test(declaration.sha256)
    ) {
      fail("A pinned Kenney registry digest descriptor is invalid.");
    }

    const rootAddress = resolvedSameOriginUrl(
      declaration.rootPath,
      application,
      application.origin,
      "A Kenney kit root",
    );
    const registryAddress = resolvedSameOriginUrl(
      declaration.registryPath,
      rootAddress,
      application.origin,
      "A Kenney registry",
    );
    if (
      roots.has(rootAddress.href) ||
      !registryAddress.pathname.startsWith(rootAddress.pathname)
    ) {
      fail("A pinned Kenney kit root is duplicated or escaped.");
    }

    totalBytes += declaration.bytes;
    if (totalBytes > MAX_TOTAL_REGISTRY_BYTES) {
      fail("The pinned Kenney registries exceed their total byte budget.");
    }
    namespaces.add(declaration.namespace);
    registryIds.add(declaration.registryId);
    roots.add(rootAddress.href);
    declarations.push({
      ...declaration,
      rootUrl: rootAddress.href,
      registryUrl: registryAddress.href,
    });
  }
  return declarations;
}

async function sha256Hex(bytes, cryptoImpl) {
  const digest = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function readExactResponse(response, declaration) {
  if (typeof response?.body?.getReader !== "function") {
    fail(
      `${declaration.registryId} did not provide a bounded response stream.`,
    );
  }
  // Fetch exposes decoded body bytes. CDN, browser, and service-worker cache
  // layers may retain an encoded Content-Length while removing the matching
  // Content-Encoding metadata, so transport headers cannot safely describe
  // these bytes. The fixed-size decoded stream remains the bounded authority.
  const output = new Uint8Array(declaration.bytes);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (
        !(value instanceof Uint8Array) ||
        value.byteLength > output.byteLength - offset
      ) {
        try {
          await reader.cancel("Kenney registry exceeded its pinned size.");
        } catch {
          // The byte-size failure below remains authoritative.
        }
        integrityFail(`${declaration.registryId} failed its byte-size check.`);
      }
      output.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== declaration.bytes) {
    integrityFail(`${declaration.registryId} failed its byte-size check.`);
  }
  return output;
}

async function fetchVerifiedRegistryBytes({
  declaration,
  fetchImpl,
  cryptoImpl,
  cache,
}) {
  const response = await fetchImpl(declaration.registryUrl, {
    cache,
    credentials: "same-origin",
    redirect: "error",
  });
  if (!response?.ok) {
    fail(`${declaration.registryId} returned ${response?.status || 0}.`);
  }
  if (
    typeof response.url === "string" &&
    response.url.length > 0 &&
    response.url !== declaration.registryUrl
  ) {
    fail(`${declaration.registryId} was redirected from its pinned URL.`);
  }
  const bytes = await readExactResponse(response, declaration);
  if ((await sha256Hex(bytes, cryptoImpl)) !== declaration.sha256) {
    integrityFail(`${declaration.registryId} failed its SHA-256 check.`);
  }
  return bytes;
}

async function fetchVerifiedRegistry({ declaration, fetchImpl, cryptoImpl }) {
  let bytes;
  try {
    bytes = await fetchVerifiedRegistryBytes({
      declaration,
      fetchImpl,
      cryptoImpl,
      cache: "no-cache",
    });
  } catch (caught) {
    if (!(caught instanceof KenneyRegistryIntegrityError)) throw caught;
    // A previously active production worker can hold exact, once-valid bytes
    // at this stable URL after a catalogue expansion. `no-store` is deliberately
    // bypassed by Vincity's worker, so one retry reaches the current deployment.
    bytes = await fetchVerifiedRegistryBytes({
      declaration,
      fetchImpl,
      cryptoImpl,
      cache: "no-store",
    });
  }
  let registry;
  try {
    registry = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    fail(`${declaration.registryId} is not valid UTF-8 JSON.`);
  }
  return registry;
}

function boundedAssetId(value, label) {
  if (
    typeof value !== "string" ||
    value.length > 96 ||
    !ASSET_ID_PATTERN.test(value)
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function boundedText(value, label, { optional = false } = {}) {
  if (optional && (value === undefined || value === null)) return null;
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 160 ||
    value !== value.trim() ||
    value !== value.normalize("NFC") ||
    CONTROL_CHARACTER_PATTERN.test(value)
  ) {
    fail(`${label} is invalid.`);
  }
  return value;
}

function normalizedDependencies(value, assetId) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.length > 16) {
    fail(`${assetId} has an invalid dependency list.`);
  }
  const dependencies = value.map((dependency) =>
    boundedAssetId(dependency, `${assetId} dependency`),
  );
  if (
    new Set(dependencies).size !== dependencies.length ||
    dependencies.includes(assetId)
  ) {
    fail(`${assetId} has duplicated or self-referencing dependencies.`);
  }
  return dependencies;
}

function modelBounds(value, assetId) {
  exactObject(
    value,
    ["coordinateSpace", "units", "min", "max"],
    `${assetId} bounds`,
  );
  if (
    value.coordinateSpace !== "model-local" ||
    typeof value.units !== "string" ||
    !NAMESPACE_PATTERN.test(value.units) ||
    !Array.isArray(value.min) ||
    !Array.isArray(value.max) ||
    value.min.length !== 3 ||
    value.max.length !== 3 ||
    ![...value.min, ...value.max].every(Number.isFinite) ||
    value.max.some((maximum, index) => maximum <= value.min[index])
  ) {
    fail(`${assetId} has malformed model-local bounds.`);
  }
  return {
    coordinateSpace: value.coordinateSpace,
    units: value.units,
    min: [...value.min],
    max: [...value.max],
  };
}

function pixelDimensions(value, assetId) {
  if (value === undefined) return null;
  exactObject(
    value,
    ["width", "height", "bitDepth", "colorType"],
    `${assetId} pixel dimensions`,
  );
  if (
    !Number.isSafeInteger(value.width) ||
    value.width < 1 ||
    value.width > 16_384 ||
    !Number.isSafeInteger(value.height) ||
    value.height < 1 ||
    value.height > 16_384 ||
    ![1, 2, 4, 8, 16].includes(value.bitDepth) ||
    typeof value.colorType !== "string" ||
    value.colorType.length < 1 ||
    value.colorType.length > 32
  ) {
    fail(`${assetId} has invalid pixel dimensions.`);
  }
  return { ...value };
}

function descriptorFromAsset(asset, declaration, registry) {
  if (!asset || typeof asset !== "object" || Array.isArray(asset)) {
    fail(`${declaration.registryId} contains a non-object asset.`);
  }
  const sourceAssetId = boundedAssetId(
    asset.id,
    `An asset ID in ${declaration.registryId}`,
  );
  const namespacedId = `${declaration.namespace}:${sourceAssetId}`;
  safeRelativePath(asset.path, `${namespacedId} path`);
  const requiredSuffix = SUPPORTED_MEDIA_TYPES[asset.mediaType];
  if (
    typeof requiredSuffix !== "string" ||
    !asset.path.toLowerCase().endsWith(requiredSuffix) ||
    !Number.isSafeInteger(asset.bytes) ||
    asset.bytes < 1 ||
    asset.bytes > MAX_ASSET_BYTES ||
    typeof asset.sha256 !== "string" ||
    !SHA256_PATTERN.test(asset.sha256) ||
    asset.geographicTruth !== false ||
    asset.collision !== "none"
  ) {
    fail(`${namespacedId} has an invalid runtime descriptor.`);
  }
  const assetAddress = resolvedSameOriginUrl(
    asset.path,
    declaration.rootUrl,
    new URL(declaration.rootUrl).origin,
    `${namespacedId} asset`,
  );
  if (
    !assetAddress.pathname.startsWith(new URL(declaration.rootUrl).pathname)
  ) {
    fail(`${namespacedId} escapes its pinned kit root.`);
  }

  const dependencies = normalizedDependencies(
    asset.dependencies,
    sourceAssetId,
  );
  let bounds = null;
  let dimensions = null;
  if (asset.mediaType === GLB_MEDIA_TYPE) {
    bounds = modelBounds(asset.bounds, namespacedId);
  } else {
    if (asset.bounds !== null || dependencies.length !== 0) {
      fail(`${namespacedId} has invalid image bounds or dependencies.`);
    }
    dimensions = pixelDimensions(asset.pixelDimensions, namespacedId);
  }

  const frontAxis = asset.frontAxis ?? null;
  if (frontAxis !== null && !["+X", "-X", "+Z", "-Z"].includes(frontAxis)) {
    fail(`${namespacedId} has an unsupported front axis.`);
  }

  return {
    id: namespacedId,
    sourceAssetId,
    namespace: declaration.namespace,
    registryId: declaration.registryId,
    kitName: boundedText(registry.kit.name, `${namespacedId} kit name`),
    rootUrl: declaration.rootUrl,
    path: asset.path,
    url: assetAddress.href,
    kind: boundedText(asset.kind, `${namespacedId} kind`),
    semanticCategory: boundedText(
      asset.semanticCategory,
      `${namespacedId} semantic category`,
      { optional: true },
    ),
    mediaType: asset.mediaType,
    bytes: asset.bytes,
    sha256: asset.sha256,
    dependencies,
    bounds,
    pixelDimensions: dimensions,
    frontAxis,
    geographicTruth: false,
    collision: "none",
  };
}

function validateRegistry(registry, declaration) {
  if (
    !registry ||
    typeof registry !== "object" ||
    Array.isArray(registry) ||
    registry.schemaVersion !== 1 ||
    registry.registryId !== declaration.registryId ||
    !registry.kit ||
    typeof registry.kit !== "object" ||
    Array.isArray(registry.kit) ||
    registry.kit.creator !== "Kenney" ||
    !registry.usage ||
    registry.usage.geographicTruth !== false ||
    registry.usage.collision !== "none" ||
    !Array.isArray(registry.assets) ||
    registry.assets.length < 1 ||
    registry.assets.length > MAX_ASSETS_PER_REGISTRY
  ) {
    fail(`${declaration.registryId} has an unsupported registry shape.`);
  }

  const descriptors = registry.assets.map((asset) =>
    descriptorFromAsset(asset, declaration, registry),
  );
  const localIds = new Set();
  const paths = new Set();
  for (const descriptor of descriptors) {
    if (localIds.has(descriptor.sourceAssetId)) {
      fail(
        `${declaration.registryId} repeats asset ID ${descriptor.sourceAssetId}.`,
      );
    }
    if (paths.has(descriptor.path)) {
      fail(`${declaration.registryId} repeats asset path ${descriptor.path}.`);
    }
    localIds.add(descriptor.sourceAssetId);
    paths.add(descriptor.path);
  }

  const byLocalId = new Map(
    descriptors.map((descriptor) => [descriptor.sourceAssetId, descriptor]),
  );
  for (const descriptor of descriptors) {
    for (const dependencyId of descriptor.dependencies) {
      const dependency = byLocalId.get(dependencyId);
      if (!dependency || dependency.mediaType !== PNG_MEDIA_TYPE) {
        fail(`${descriptor.id} has a missing or incompatible dependency.`);
      }
    }
    descriptor.dependencies = descriptor.dependencies.map(
      (dependencyId) => `${declaration.namespace}:${dependencyId}`,
    );
  }
  return descriptors;
}

function mergeVerifiedRegistries(declarations, registries) {
  const assets = [];
  const registryEntries = [];
  const assetIds = new Set();
  let totalAssetBytes = 0;

  for (let index = 0; index < declarations.length; index += 1) {
    const declaration = declarations[index];
    const descriptors = validateRegistry(registries[index], declaration);
    for (const descriptor of descriptors) {
      if (assetIds.has(descriptor.id)) {
        fail(`The merged Kenney catalogue repeats ${descriptor.id}.`);
      }
      assetIds.add(descriptor.id);
      assets.push(descriptor);
      totalAssetBytes += descriptor.bytes;
      if (
        assets.length > MAX_TOTAL_ASSETS ||
        totalAssetBytes > MAX_TOTAL_ASSET_BYTES
      ) {
        fail("The merged Kenney catalogue exceeds its runtime asset budget.");
      }
    }
    registryEntries.push({
      namespace: declaration.namespace,
      registryId: declaration.registryId,
      registryUrl: declaration.registryUrl,
      rootUrl: declaration.rootUrl,
      bytes: declaration.bytes,
      sha256: declaration.sha256,
      assetIds: descriptors.map(({ id }) => id),
    });
  }

  const assetsById = Object.fromEntries(
    assets.map((descriptor) => [descriptor.id, descriptor]),
  );
  const boundsById = Object.fromEntries(
    assets.map((descriptor) => [descriptor.id, descriptor.bounds]),
  );
  const registriesByNamespace = Object.fromEntries(
    registryEntries.map((entry) => [entry.namespace, entry]),
  );
  const aliasesById = Object.fromEntries(
    assets
      .filter(({ namespace }) => namespace === "starter")
      .map(({ id, sourceAssetId }) => [sourceAssetId, id]),
  );
  return deepFreeze({
    schemaVersion: 1,
    idConvention: KENNEY_ASSET_ID_CONVENTION,
    assets,
    assetsById,
    boundsById,
    registries: registryEntries,
    registriesByNamespace,
    aliasesById,
    totalAssetBytes,
  });
}

/**
 * Fetch, hash, parse, validate, namespace, and freeze all source-controlled
 * Kenney kit registries. `registryDeclarations` is injectable so a caller can
 * test or stage an additional source-controlled pin without weakening the
 * default runtime trust anchors.
 */
export async function loadVerifiedKenneyAssetCatalogue({
  baseUrl = globalThis.location?.href,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  registryDeclarations = PINNED_KENNEY_REGISTRIES,
} = {}) {
  if (
    typeof baseUrl !== "string" ||
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function"
  ) {
    fail("Verified Kenney catalogue loading is unavailable.");
  }
  const declarations = validateDeclarations(registryDeclarations, baseUrl);
  const registries = await Promise.all(
    declarations.map((declaration) =>
      fetchVerifiedRegistry({ declaration, fetchImpl, cryptoImpl }),
    ),
  );
  return mergeVerifiedRegistries(declarations, registries);
}

export const KENNEY_ASSET_CATALOGUE_LIMITS = Object.freeze({
  maximumRegistries: MAX_REGISTRIES,
  maximumRegistryBytes: MAX_REGISTRY_BYTES,
  maximumTotalRegistryBytes: MAX_TOTAL_REGISTRY_BYTES,
  maximumAssetsPerRegistry: MAX_ASSETS_PER_REGISTRY,
  maximumTotalAssets: MAX_TOTAL_ASSETS,
  maximumAssetBytes: MAX_ASSET_BYTES,
  maximumTotalAssetBytes: MAX_TOTAL_ASSET_BYTES,
  supportedMediaTypes: Object.freeze(Object.keys(SUPPORTED_MEDIA_TYPES)),
});
