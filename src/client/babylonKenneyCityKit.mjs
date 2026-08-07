// @ts-check

import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import { Layer } from "@babylonjs/core/Layers/layer.js";
import { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
import "@babylonjs/loaders/glTF/index.js";
import {
  createKenneyCityLayout,
  KENNEY_ALL_BUILDING_ASSET_IDS,
  KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE,
  KENNEY_VISUAL_GRID_CELL_M,
} from "./kenneyCityLayout.mjs";
import {
  loadVerifiedKenneyAssetCatalogue,
  PINNED_KENNEY_REGISTRIES,
} from "./kenneyAssetCatalogue.mjs";

export const KENNEY_CITY_KIT_COMMIT =
  "4535092b740b378b700efd9df9e27a631815b84a";

const KIT_ROOT = "./vendor/kenney/starter-kit-city-builder/";
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const GLB_MEDIA_TYPE = "model/gltf-binary";
const PNG_MEDIA_TYPE = "image/png";
const BUILDING_PRESENTATION_MEDIA_TYPE =
  "application/vnd.vincity.building-presentation+json";
const BUILDING_PRESENTATION_KIND = "canonical-building-presentation-input";
const BUILDING_PRESENTATION_OWNERSHIP_RULE =
  "geometry-vertex-mean-half-open-tile-v1";
const MAX_BUILDING_PRESENTATION_BYTES = 4 * 1024 * 1024;
const KENNEY_BUILDING_ASSET_ID_SET = new Set(KENNEY_ALL_BUILDING_ASSET_IDS);
const KENNEY_BUILDING_REGISTRY_IDS = Object.freeze(
  PINNED_KENNEY_REGISTRIES.filter(({ namespace }) =>
    ["starter", "commercial", "industrial", "suburban", "modular"].includes(
      namespace,
    ),
  )
    .map(({ registryId }) => registryId)
    .sort(),
);
const MAX_CONCURRENT_TEMPLATE_LOADS = 4;
const REPLACED_PROCEDURAL_MATERIALS = new Set([
  "dioramaFacadeOrange",
  "dioramaFacadeCoral",
  "dioramaFacadeBlue",
  "dioramaFacadeGreen",
  "dioramaFacadePurple",
  "dioramaTrim",
  "dioramaRoof",
  "dioramaWindow",
  "dioramaStorefront",
  "dioramaPlaceCafe",
  "dioramaPlaceStay",
  "dioramaPlaceRetail",
  "dioramaPlaceGeneral",
  "dioramaTreeTrunk",
  "dioramaTreeFoliage",
  "dioramaTreeFoliageLight",
  "dioramaStreetMetal",
  "dioramaStreetLight",
]);
const REPLACED_PROCEDURAL_BUILDING_MATERIALS = new Set([
  "dioramaFacadeOrange",
  "dioramaFacadeCoral",
  "dioramaFacadeBlue",
  "dioramaFacadeGreen",
  "dioramaFacadePurple",
  "dioramaTrim",
  "dioramaRoof",
  "dioramaWindow",
  "dioramaStorefront",
]);
const OVERVIEW_HIDDEN_PROCEDURAL_MATERIALS = new Set(["dioramaGround"]);
export const KENNEY_DAY_SKYBOX_ASSET_ID = "skybox:skybox-day";
export const KENNEY_SKY_VERTICAL_SCALE = 0.72;
export const KENNEY_SKY_VERTICAL_OFFSET = 0.16;

function asset(id, path, mediaType, bytes, sha256) {
  return Object.freeze({ id, path, mediaType, bytes, sha256 });
}

/** Legacy exact Starter descriptors retained for compatibility tooling/tests. */
export const KENNEY_CITY_KIT_ASSETS = Object.freeze([
  asset(
    "colormap",
    "models/Textures/colormap.png",
    "image/png",
    10_108,
    "106cf02e0d6dccded6d9f90c2ae6a51eb94c6301645fea159e834c44ed4708a3",
  ),
  asset(
    "building-garage",
    "models/building-garage.glb",
    "model/gltf-binary",
    19_204,
    "7373b558fc9b1e27e60b60ca1ce53000af7e132d7304eeb6d49b47528a3b6806",
  ),
  asset(
    "building-small-a",
    "models/building-small-a.glb",
    "model/gltf-binary",
    39_660,
    "22ce989013bd16b1732e81798e343cf85f947e92b6c93825b18131feded48e07",
  ),
  asset(
    "building-small-b",
    "models/building-small-b.glb",
    "model/gltf-binary",
    49_764,
    "0bc8459045975158524753d6b648ff77e5f91fe8c033bc4886930b6d55543a2b",
  ),
  asset(
    "building-small-c",
    "models/building-small-c.glb",
    "model/gltf-binary",
    70_088,
    "3ea0f46fbed4e0acba7fda365cd968b3f23a6e02b9fee79dd54c99c42ffadf2f",
  ),
  asset(
    "building-small-d",
    "models/building-small-d.glb",
    "model/gltf-binary",
    39_348,
    "0ab476fbd7956cea52e590a8e68e351ce2f6fc04df158aa3f5a76b7744bf37a0",
  ),
  asset(
    "grass-trees",
    "models/grass-trees.glb",
    "model/gltf-binary",
    38_160,
    "cb06d03cc1c64ca7e7692c0aef3628d8e7cd4afee69093025f9ddd668653a4ce",
  ),
  asset(
    "grass-trees-tall",
    "models/grass-trees-tall.glb",
    "model/gltf-binary",
    47_016,
    "d23e3b722453236bf6f4f8922b7bf64f81a7f3f804848a89c4b100ccbf13abef",
  ),
  asset(
    "grass",
    "models/grass.glb",
    "model/gltf-binary",
    4_604,
    "3e3ec91132ad8519967aa2e4c0bedbab2aeed39b5714d66068bb75648ae73a52",
  ),
  asset(
    "pavement",
    "models/pavement.glb",
    "model/gltf-binary",
    3_620,
    "60152776325d436761a13eb0c2ec9368b393bc82cf754b63cab810d79639ade9",
  ),
  asset(
    "pavement-fountain",
    "models/pavement-fountain.glb",
    "model/gltf-binary",
    14_076,
    "ea2996089e90a79ba13d764106d374486bb8137666cf1cdbaebd1927ef365185",
  ),
  asset(
    "road-corner",
    "models/road-corner.glb",
    "model/gltf-binary",
    11_096,
    "85aec60d66c5084bb658274a1468139a5def1e9e9575c01286ed6c2069916789",
  ),
  asset(
    "road-intersection",
    "models/road-intersection.glb",
    "model/gltf-binary",
    13_140,
    "0212ffe9945b933535503372855c54dee20d54ddfc07e1c72963e67558a14183",
  ),
  asset(
    "road-split",
    "models/road-split.glb",
    "model/gltf-binary",
    9_400,
    "31bf582953db8315edfade4ba49d81145a78bda9757b6442dc417e14cc84b5ff",
  ),
  asset(
    "road-straight",
    "models/road-straight.glb",
    "model/gltf-binary",
    6_148,
    "008a6305de778439d1a99be78a3e0945c72a9bc9cc0bade1b51a666d5db01d0b",
  ),
  asset(
    "road-straight-lightposts",
    "models/road-straight-lightposts.glb",
    "model/gltf-binary",
    18_216,
    "fc5340621fefdd43ab0bbf4bdaa41de9822dc545ce787fbfd92b75ce85d51e62",
  ),
]);

const ASSETS_BY_ID = new Map(
  KENNEY_CITY_KIT_ASSETS.map((descriptor) => [descriptor.id, descriptor]),
);

function normalizedError(error) {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error) return new Error(error);
  return new Error("The Kenney city presentation failed to load.");
}

/** @param {Layer} layer */
export function configureKenneySkyLayerBackground(layer) {
  if (!layer?.texture || typeof layer.dispose !== "function") {
    throw new Error("The Kenney sky layer is invalid.");
  }
  layer.isBackground = true;
  layer.isEnabled = true;
  layer.applyPostProcess = true;
  layer.texture.vScale = KENNEY_SKY_VERTICAL_SCALE;
  layer.texture.vOffset = KENNEY_SKY_VERTICAL_OFFSET;
  layer.texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return layer;
}

/**
 * The equirectangular panorama is useful at street level, but its lower
 * hemisphere reads as a blue floor through gaps in the miniature overview.
 * Keep it outside the depth buffer and show it only in Street 3D.
 *
 * @param {Layer|{isEnabled:boolean, dispose:Function}} layer
 * @param {string} cameraMode
 */
export function setKenneySkyLayerCameraMode(layer, cameraMode) {
  if (
    !layer ||
    typeof layer.dispose !== "function" ||
    !["overview", "street"].includes(cameraMode)
  ) {
    throw new Error("The Kenney sky camera mode is invalid.");
  }
  layer.isEnabled = cameraMode === "street";
  return layer;
}

function defaultSkyLayerLoader(textureUrl, scene, descriptor) {
  return new Promise((resolve, reject) => {
    let layer = null;
    let settled = false;
    const fail = (message, exception) => {
      if (settled) return;
      settled = true;
      disposeBestEffort(layer);
      reject(
        normalizedError(
          exception || message || `${descriptor.id} failed to load.`,
        ),
      );
    };
    const complete = () => {
      if (settled) return;
      settled = true;
      resolve(layer);
    };
    try {
      layer = new Layer("kenney-day-sky", null, scene, true);
      layer.texture = new Texture(textureUrl, scene, {
        noMipmap: false,
        // Kenney's panorama is stored with the sky at the top. Babylon's
        // screen-space Layer UVs otherwise turn that cloud band into a false
        // ground layer below the street horizon.
        invertY: true,
        onLoad: complete,
        onError: fail,
        useSRGBBuffer: true,
      });
      configureKenneySkyLayerBackground(layer);
      // A verified same-origin blob can finish decoding before the adapter
      // returns from construction.
      queueMicrotask(() => {
        if (layer?.texture?.isReady?.()) complete();
      });
    } catch (caught) {
      fail(null, caught);
    }
  });
}

function exactRegisteredAsset(input) {
  const registered = ASSETS_BY_ID.get(input?.id);
  if (
    !registered ||
    input.path !== registered.path ||
    input.mediaType !== registered.mediaType ||
    input.bytes !== registered.bytes ||
    input.sha256 !== registered.sha256 ||
    !SHA256_PATTERN.test(input.sha256)
  ) {
    throw new Error("The Kenney asset descriptor is not admitted.");
  }
  return registered;
}

function assetUrl(descriptor, baseUrl) {
  let applicationUrl;
  let resolved;
  try {
    applicationUrl = new URL(baseUrl);
    resolved = new URL(`${KIT_ROOT}${descriptor.path}`, applicationUrl);
  } catch {
    throw new Error("The Kenney asset base URL is invalid.");
  }
  if (
    !["http:", "https:"].includes(applicationUrl.protocol) ||
    resolved.origin !== applicationUrl.origin ||
    applicationUrl.username ||
    applicationUrl.password
  ) {
    throw new Error("Kenney assets must use same-origin HTTP URLs.");
  }
  return resolved.href;
}

async function sha256Hex(bytes, cryptoImpl) {
  const digest = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Fetch and verify a pinned built-in art asset before parsing it. */
export async function fetchVerifiedKenneyCityKitAsset({
  descriptor: inputDescriptor,
  baseUrl = globalThis.location?.href,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
}) {
  const descriptor = exactRegisteredAsset(inputDescriptor);
  if (
    typeof baseUrl !== "string" ||
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function"
  ) {
    throw new Error("Verified Kenney asset loading is unavailable.");
  }
  const response = await fetchImpl(assetUrl(descriptor, baseUrl), {
    cache: "no-cache",
  });
  if (!response?.ok || typeof response.arrayBuffer !== "function") {
    throw new Error(`${descriptor.id} returned ${response?.status || 0}.`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== descriptor.bytes) {
    throw new Error(`${descriptor.id} failed its byte-size check.`);
  }
  if ((await sha256Hex(bytes, cryptoImpl)) !== descriptor.sha256) {
    throw new Error(`${descriptor.id} failed its SHA-256 check.`);
  }
  return bytes;
}

function catalogueAssetUrl(descriptor, baseUrl) {
  let applicationUrl;
  let resolved;
  try {
    applicationUrl = new URL(baseUrl);
    resolved = new URL(descriptor?.url);
  } catch {
    throw new Error("The Kenney catalogue asset URL is invalid.");
  }
  if (
    !descriptor ||
    typeof descriptor.id !== "string" ||
    descriptor.id.length < 1 ||
    descriptor.id.length > 192 ||
    ![GLB_MEDIA_TYPE, PNG_MEDIA_TYPE].includes(descriptor.mediaType) ||
    !Number.isSafeInteger(descriptor.bytes) ||
    descriptor.bytes < 1 ||
    descriptor.bytes > 32 * 1024 * 1024 ||
    typeof descriptor.sha256 !== "string" ||
    !SHA256_PATTERN.test(descriptor.sha256) ||
    !["http:", "https:"].includes(applicationUrl.protocol) ||
    !["http:", "https:"].includes(resolved.protocol) ||
    applicationUrl.username ||
    applicationUrl.password ||
    resolved.origin !== applicationUrl.origin ||
    resolved.username ||
    resolved.password ||
    resolved.search ||
    resolved.hash
  ) {
    throw new Error("The Kenney catalogue asset descriptor is invalid.");
  }
  return resolved.href;
}

function assetByteLength(bytes) {
  if (bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) {
    return bytes.byteLength;
  }
  throw new Error("The Kenney asset loader returned invalid bytes.");
}

class KenneyCatalogueAssetIntegrityError extends Error {}

async function verifyCatalogueAssetBytes(bytes, descriptor, cryptoImpl) {
  if (assetByteLength(bytes) !== descriptor.bytes) {
    throw new KenneyCatalogueAssetIntegrityError(
      `${descriptor.id} failed its byte-size check.`,
    );
  }
  if ((await sha256Hex(bytes, cryptoImpl)) !== descriptor.sha256) {
    throw new KenneyCatalogueAssetIntegrityError(
      `${descriptor.id} failed its SHA-256 check.`,
    );
  }
  return bytes;
}

async function readExactCatalogueAssetResponse(response, descriptor) {
  if (typeof response?.body?.getReader !== "function") {
    throw new Error(`${descriptor.id} did not provide a bounded byte stream.`);
  }
  const output = new Uint8Array(descriptor.bytes);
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
          await reader.cancel("Kenney asset exceeded its registered size.");
        } catch {
          // The byte-size failure below remains authoritative.
        }
        throw new KenneyCatalogueAssetIntegrityError(
          `${descriptor.id} failed its byte-size check.`,
        );
      }
      output.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== descriptor.bytes) {
    throw new KenneyCatalogueAssetIntegrityError(
      `${descriptor.id} failed its byte-size check.`,
    );
  }
  return output;
}

async function fetchCatalogueAssetBytes({
  descriptor,
  baseUrl,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
}) {
  if (
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function"
  ) {
    throw new Error("Verified Kenney catalogue asset loading is unavailable.");
  }
  const url = catalogueAssetUrl(descriptor, baseUrl);
  const request = async (cache) => {
    const response = await fetchImpl(url, {
      cache,
      credentials: "same-origin",
      redirect: "error",
    });
    if (!response?.ok) {
      throw new Error(`${descriptor.id} returned ${response?.status || 0}.`);
    }
    if (
      typeof response.url === "string" &&
      response.url.length > 0 &&
      response.url !== url
    ) {
      throw new Error(
        `${descriptor.id} was redirected from its registered URL.`,
      );
    }
    // The decoded stream, not transformable HTTP transfer metadata, is the
    // integrity boundary. `readExactCatalogueAssetResponse` preallocates the
    // registered size and rejects both truncated and oversized decoded bodies.
    return verifyCatalogueAssetBytes(
      await readExactCatalogueAssetResponse(response, descriptor),
      descriptor,
      cryptoImpl,
    );
  };

  try {
    return await request("no-cache");
  } catch (caught) {
    if (!(caught instanceof KenneyCatalogueAssetIntegrityError)) throw caught;
    return request("no-store");
  }
}

function buildingPresentationArtifactUrl(artifact, manifestUrl, baseUrl) {
  let manifestAddress;
  let artifactAddress;
  try {
    manifestAddress = new URL(manifestUrl, baseUrl);
    artifactAddress = new URL(artifact?.url, manifestAddress);
  } catch {
    throw new Error("The building-presentation artifact URL is invalid.");
  }
  if (
    !["http:", "https:"].includes(manifestAddress.protocol) ||
    !["http:", "https:"].includes(artifactAddress.protocol) ||
    manifestAddress.origin !== artifactAddress.origin ||
    manifestAddress.username ||
    manifestAddress.password ||
    artifactAddress.username ||
    artifactAddress.password
  ) {
    throw new Error(
      "Building-presentation artifacts must use same-origin HTTP URLs.",
    );
  }
  return artifactAddress.href;
}

function validateBuildingPresentationReference(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    input.productKind !== BUILDING_PRESENTATION_KIND ||
    typeof input.artifactId !== "string" ||
    input.artifactId.length < 1 ||
    input.artifactId.length > 192 ||
    input.artifactId !== input.artifact?.id ||
    input.artifact?.mediaType !== BUILDING_PRESENTATION_MEDIA_TYPE ||
    !Number.isSafeInteger(input.artifact?.bytes) ||
    input.artifact.bytes < 1 ||
    input.artifact.bytes > MAX_BUILDING_PRESENTATION_BYTES ||
    !/^sha256:[a-f0-9]{64}$/.test(input.artifact?.digest || "") ||
    typeof input.artifact?.url !== "string" ||
    input.artifact.url.length < 1 ||
    input.artifact.url.length > 2_048 ||
    !Number.isSafeInteger(input.canonicalFeatureCount) ||
    input.canonicalFeatureCount < 0 ||
    input.canonicalFeatureCount >
      KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE ||
    !Number.isSafeInteger(input.placementCount) ||
    input.placementCount < input.canonicalFeatureCount ||
    input.placementCount > KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE ||
    input.ownershipRule !== BUILDING_PRESENTATION_OWNERSHIP_RULE
  ) {
    throw new Error("The building-presentation reference is invalid.");
  }
  return input;
}

function validateBuildingPresentationDocument(
  document,
  { presentation, releaseId, tileId, origin },
) {
  if (
    !document ||
    typeof document !== "object" ||
    Array.isArray(document) ||
    document.schemaVersion !== 1 ||
    document.productKind !== BUILDING_PRESENTATION_KIND ||
    document.releaseId !== releaseId ||
    document.tileId !== tileId ||
    document.ownershipRule !== BUILDING_PRESENTATION_OWNERSHIP_RULE ||
    document.coordinateSystem?.crs !== "EPSG:32649-local" ||
    document.coordinateSystem?.origin?.crs !== "EPSG:32649" ||
    document.coordinateSystem.origin.eastingM !== origin.eastingM ||
    document.coordinateSystem.origin.northingM !== origin.northingM ||
    document.canonicalFeatureCount !== presentation.canonicalFeatureCount ||
    document.placementCount !== presentation.placementCount ||
    document.tileReferenceRule !== "canonical-core-intersection-v1" ||
    document.assetSelectionRule !== "kenney-complete-prefab-in-footprint-v2" ||
    document.minimumUniformScaleM !== 0.02 ||
    document.lowConfidenceScaleRule !==
      "source-sliver-uniform-prefab-reduction-v1" ||
    !Array.isArray(document.lowConfidenceScaleFeatureIds) ||
    new Set(document.lowConfidenceScaleFeatureIds).size !==
      document.lowConfidenceScaleFeatureIds.length ||
    document.lowConfidenceScaleFeatureIds.some(
      (featureId, index) =>
        typeof featureId !== "string" ||
        (index > 0 &&
          document.lowConfidenceScaleFeatureIds[index - 1] >= featureId),
    ) ||
    !Array.isArray(document.assetCatalogueRegistryIds) ||
    document.assetCatalogueRegistryIds.length !==
      KENNEY_BUILDING_REGISTRY_IDS.length ||
    document.assetCatalogueRegistryIds.some(
      (registryId, index) => registryId !== KENNEY_BUILDING_REGISTRY_IDS[index],
    ) ||
    !Array.isArray(document.placements) ||
    document.placements.length !== presentation.placementCount ||
    document.placements.length > KENNEY_MAX_STREAMED_BUILDING_INSTANCES_PER_TILE
  ) {
    throw new Error("The building-presentation document is incompatible.");
  }
  const instanceIds = new Set();
  const featureIds = new Set();
  for (const placement of document.placements) {
    if (
      !placement ||
      typeof placement !== "object" ||
      Array.isArray(placement) ||
      typeof placement.instanceId !== "string" ||
      placement.instanceId.length < 1 ||
      placement.instanceId.length > 512 ||
      instanceIds.has(placement.instanceId) ||
      typeof placement.assetId !== "string" ||
      placement.assetId.length < 1 ||
      placement.assetId.length > 192 ||
      !KENNEY_BUILDING_ASSET_ID_SET.has(placement.assetId) ||
      typeof placement.featureId !== "string" ||
      placement.featureId.length < 1 ||
      placement.featureId.length > 240 ||
      placement.kind !== "building" ||
      !placement.position ||
      typeof placement.position !== "object" ||
      Array.isArray(placement.position) ||
      !Number.isFinite(placement.position.x) ||
      !Number.isFinite(placement.position.y) ||
      !Number.isFinite(placement.position.z) ||
      Math.abs(placement.position.x) > 50_000 ||
      Math.abs(placement.position.y) > 1_000 ||
      Math.abs(placement.position.z) > 50_000 ||
      !Number.isFinite(placement.yawRad) ||
      Math.abs(placement.yawRad) > Math.PI * 2 + 1e-7 ||
      !Number.isFinite(placement.uniformScale) ||
      placement.uniformScale < 0.02 ||
      placement.uniformScale > 12
    ) {
      throw new Error("A building-presentation placement is invalid.");
    }
    instanceIds.add(placement.instanceId);
    featureIds.add(placement.featureId);
  }
  if (featureIds.size !== presentation.canonicalFeatureCount) {
    throw new Error(
      "The building-presentation document has incomplete canonical coverage.",
    );
  }
  const lowConfidenceScaleFeatureIds = [
    ...new Set(
      document.placements
        .filter(({ uniformScale }) => uniformScale < 0.35)
        .map(({ featureId }) => featureId),
    ),
  ].sort();
  if (
    JSON.stringify(lowConfidenceScaleFeatureIds) !==
    JSON.stringify(document.lowConfidenceScaleFeatureIds)
  ) {
    throw new Error(
      "The building-presentation low-confidence scale report is invalid.",
    );
  }
  return document;
}

/** Fetch, hash-check, parse, and structurally validate one tile sidecar. */
export async function fetchVerifiedKenneyBuildingPresentation({
  presentation: inputPresentation,
  manifestUrl,
  baseUrl = globalThis.location?.href,
  releaseId,
  tileId,
  origin,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
}) {
  const presentation = validateBuildingPresentationReference(inputPresentation);
  if (
    typeof manifestUrl !== "string" ||
    typeof baseUrl !== "string" ||
    typeof releaseId !== "string" ||
    typeof tileId !== "string" ||
    origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM) ||
    typeof fetchImpl !== "function" ||
    typeof cryptoImpl?.subtle?.digest !== "function"
  ) {
    throw new Error("Verified building-presentation loading is unavailable.");
  }
  const url = buildingPresentationArtifactUrl(
    presentation.artifact,
    manifestUrl,
    baseUrl,
  );
  const response = await fetchImpl(url, {
    cache: "force-cache",
    credentials: "same-origin",
    redirect: "error",
  });
  if (!response?.ok) {
    throw new Error(
      `${presentation.artifact.id} returned ${response?.status || 0}.`,
    );
  }
  if (
    typeof response.url === "string" &&
    response.url.length > 0 &&
    response.url !== url
  ) {
    throw new Error(`${presentation.artifact.id} was redirected.`);
  }
  const bytes = await readExactCatalogueAssetResponse(
    response,
    presentation.artifact,
  );
  if (
    `sha256:${await sha256Hex(bytes, cryptoImpl)}` !==
    presentation.artifact.digest
  ) {
    throw new Error(`${presentation.artifact.id} failed its SHA-256 check.`);
  }
  let document;
  try {
    document = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    throw new Error(`${presentation.artifact.id} is not valid UTF-8 JSON.`);
  }
  return validateBuildingPresentationDocument(document, {
    presentation,
    releaseId,
    tileId,
    origin,
  });
}

/**
 * Build the only URL resolver Babylon may use while decoding a model. Each
 * admitted external PNG is replaced with an object URL backed by bytes that
 * were already size- and hash-verified by this adapter.
 */
export function createVerifiedKenneyDependencyUrlResolver({
  descriptor,
  modelUrl,
  dependencyObjectUrls,
}) {
  if (
    !descriptor ||
    typeof descriptor.id !== "string" ||
    typeof modelUrl !== "string" ||
    !(dependencyObjectUrls instanceof Map)
  ) {
    throw new Error("The Kenney model dependency resolver is invalid.");
  }
  let rootUrl;
  try {
    rootUrl = new URL("./", modelUrl).href;
  } catch {
    throw new Error("The Kenney model dependency resolver is invalid.");
  }
  const admitted = new Map();
  for (const [url, objectUrl] of dependencyObjectUrls) {
    let resolved;
    try {
      resolved = new URL(url).href;
    } catch {
      throw new Error("The Kenney model dependency resolver is invalid.");
    }
    if (typeof objectUrl !== "string" || objectUrl.length < 1) {
      throw new Error("The Kenney model dependency resolver is invalid.");
    }
    admitted.set(resolved, objectUrl);
  }
  return async (candidate) => {
    let requestedUrl;
    try {
      requestedUrl = new URL(candidate, rootUrl).href;
    } catch {
      throw new Error(
        `${descriptor.id} requested an unregistered external resource.`,
      );
    }
    const objectUrl = admitted.get(requestedUrl);
    if (!objectUrl) {
      throw new Error(
        `${descriptor.id} requested an unregistered external resource.`,
      );
    }
    return objectUrl;
  };
}

function defaultContainerLoader(
  bytes,
  scene,
  descriptor,
  { modelUrl, dependencyObjectUrls },
) {
  const rootUrl = new URL("./", modelUrl).href;
  return LoadAssetContainerAsync(new Uint8Array(bytes), scene, {
    rootUrl,
    pluginExtension: ".glb",
    name: descriptor.id,
    pluginOptions: {
      gltf: {
        preprocessUrlAsync: createVerifiedKenneyDependencyUrlResolver({
          descriptor,
          modelUrl,
          dependencyObjectUrls,
        }),
      },
    },
  });
}

function disposeContainer(container) {
  try {
    container?.removeAllFromScene?.();
  } finally {
    container?.dispose?.();
  }
}

function setVector(vector, x, y, z) {
  if (typeof vector?.set === "function") vector.set(x, y, z);
  else {
    vector.x = x;
    vector.y = y;
    vector.z = z;
  }
}

function configureInstanceRoot(root, descriptor, presentationRoot) {
  if (!root?.position || !root?.rotation || !root?.scaling) {
    throw new Error(`${descriptor.instanceId} has no transformable root.`);
  }
  root.rotationQuaternion = null;
  setVector(
    root.position,
    descriptor.position.x,
    descriptor.position.y,
    descriptor.position.z,
  );
  setVector(root.rotation, 0, descriptor.yawRad, 0);
  setVector(
    root.scaling,
    descriptor.uniformScale,
    descriptor.uniformScale,
    descriptor.uniformScale,
  );
  if (presentationRoot) root.parent = presentationRoot;
  const isPresentationOnlyMountain = descriptor.kind === "mountain-scenery";
  root.metadata = Object.freeze({
    vincityPresentation: "kenney-city-world",
    vincityPresentationKind: descriptor.kind,
    instanceId: descriptor.instanceId,
    sourceFeatureId: isPresentationOnlyMountain ? null : descriptor.featureId,
    ...(isPresentationOnlyMountain
      ? { presentationFeatureId: descriptor.featureId }
      : {}),
    geographicTruth: false,
    collision: "none",
  });
  root.isPickable = false;
  for (const mesh of root.getChildMeshes?.() ?? []) {
    mesh.isPickable = false;
    mesh.receiveShadows = false;
  }
}

function disableTemplateShadows(container) {
  for (const root of container.rootNodes) {
    for (const mesh of root.getChildMeshes?.() ?? []) {
      mesh.receiveShadows = false;
    }
  }
}

function isDisposed(node) {
  return typeof node?.isDisposed === "function" && node.isDisposed();
}

function validateRuntimeCatalogue(catalogue, baseUrl) {
  if (
    !catalogue ||
    catalogue.schemaVersion !== 1 ||
    !Array.isArray(catalogue.assets) ||
    catalogue.assets.length < 1 ||
    !catalogue.assetsById ||
    typeof catalogue.assetsById !== "object" ||
    Array.isArray(catalogue.assetsById) ||
    Object.keys(catalogue.assetsById).length !== catalogue.assets.length ||
    !catalogue.aliasesById ||
    typeof catalogue.aliasesById !== "object" ||
    Array.isArray(catalogue.aliasesById) ||
    !Array.isArray(catalogue.registries)
  ) {
    throw new Error("The verified Kenney asset catalogue is invalid.");
  }

  const assetIds = new Set();
  for (const descriptor of catalogue.assets) {
    catalogueAssetUrl(descriptor, baseUrl);
    if (
      assetIds.has(descriptor.id) ||
      !Object.hasOwn(catalogue.assetsById, descriptor.id) ||
      catalogue.assetsById[descriptor.id] !== descriptor ||
      !Array.isArray(descriptor.dependencies) ||
      descriptor.dependencies.length > 16 ||
      new Set(descriptor.dependencies).size !== descriptor.dependencies.length
    ) {
      throw new Error("The verified Kenney asset catalogue is invalid.");
    }
    if (descriptor.mediaType === GLB_MEDIA_TYPE) {
      if (
        !descriptor.bounds ||
        !Array.isArray(descriptor.bounds.min) ||
        !Array.isArray(descriptor.bounds.max) ||
        descriptor.bounds.min.length !== 3 ||
        descriptor.bounds.max.length !== 3 ||
        ![...descriptor.bounds.min, ...descriptor.bounds.max].every(
          Number.isFinite,
        )
      ) {
        throw new Error("The verified Kenney model bounds are invalid.");
      }
    } else if (descriptor.dependencies.length !== 0) {
      throw new Error("A Kenney image cannot declare runtime dependencies.");
    }
    assetIds.add(descriptor.id);
  }

  for (const descriptor of catalogue.assets) {
    for (const dependencyId of descriptor.dependencies) {
      const dependency = catalogue.assetsById[dependencyId];
      if (!dependency || dependency.mediaType !== PNG_MEDIA_TYPE) {
        throw new Error(
          `${descriptor.id} has an unavailable texture dependency.`,
        );
      }
    }
  }

  for (const [alias, assetId] of Object.entries(catalogue.aliasesById)) {
    if (
      typeof alias !== "string" ||
      alias.length < 1 ||
      alias.includes(":") ||
      typeof assetId !== "string" ||
      !Object.hasOwn(catalogue.assetsById, assetId)
    ) {
      throw new Error("The verified Kenney asset aliases are invalid.");
    }
  }
  return catalogue;
}

function layoutAssetBounds(catalogue) {
  const bounds = Object.create(null);
  for (const descriptor of catalogue.assets) {
    if (descriptor.mediaType !== GLB_MEDIA_TYPE) continue;
    const entry = Object.freeze({
      kind: descriptor.kind,
      min: Object.freeze({
        x: descriptor.bounds.min[0],
        y: descriptor.bounds.min[1],
        z: descriptor.bounds.min[2],
      }),
      max: Object.freeze({
        x: descriptor.bounds.max[0],
        y: descriptor.bounds.max[1],
        z: descriptor.bounds.max[2],
      }),
    });
    bounds[descriptor.id] = entry;
  }
  for (const [alias, assetId] of Object.entries(catalogue.aliasesById)) {
    if (bounds[assetId]) bounds[alias] = bounds[assetId];
  }
  return Object.freeze(bounds);
}

function resolveCatalogueAsset(catalogue, requestedId) {
  const qualifiedId =
    typeof requestedId === "string" &&
    Object.hasOwn(catalogue.assetsById, requestedId)
      ? requestedId
      : typeof requestedId === "string" &&
          Object.hasOwn(catalogue.aliasesById, requestedId)
        ? catalogue.aliasesById[requestedId]
        : null;
  const descriptor = catalogue.assetsById[qualifiedId];
  if (!descriptor || descriptor.mediaType !== GLB_MEDIA_TYPE) {
    throw new Error(
      `The Kenney city layout requested unknown asset ${String(requestedId)}.`,
    );
  }
  return descriptor;
}

function disposeBestEffort(disposable) {
  try {
    disposable?.dispose?.();
  } catch {
    // Continue releasing the remainder of the adapter-owned resources.
  }
}

/**
 * Run deterministic indexed work with a small concurrency ceiling. A failure
 * stops new work from being claimed, waits for already-running work to settle,
 * then reports the earliest input failure so cleanup cannot race a late load.
 *
 * @template Input, Output
 * @param {readonly Input[]} inputs
 * @param {number} limit
 * @param {(input: Input, index: number) => Promise<Output>} worker
 * @returns {Promise<Output[]>}
 */
async function mapWithBoundedConcurrency(inputs, limit, worker) {
  /** @type {Output[]} */
  const results = new Array(inputs.length);
  /** @type {unknown[]} */
  const failures = new Array(inputs.length);
  let nextIndex = 0;

  async function runWorker() {
    while (!failures.some(Boolean)) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= inputs.length) return;
      try {
        results[index] = await worker(inputs[index], index);
      } catch (caught) {
        failures[index] =
          caught || new Error("The Kenney template load failed.");
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, inputs.length) }, () => runWorker()),
  );
  const failure = failures.find(Boolean);
  if (failure) throw failure;
  return results;
}

/**
 * Load the exact CC0 Kenney templates once and instance a cosmetic Nha Trang
 * city layer shared by close overview and Street 3D. Canonical semantic,
 * collision, navigation, and road products remain authoritative in both modes.
 */
export async function createBabylonKenneyCityKit({
  scene,
  semantic,
  manifestUrl = null,
  baseUrl = globalThis.location?.href,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  loadCatalogue = () =>
    loadVerifiedKenneyAssetCatalogue({ baseUrl, fetchImpl, cryptoImpl }),
  fetchAsset = (descriptor) =>
    fetchCatalogueAssetBytes({ descriptor, baseUrl, fetchImpl, cryptoImpl }),
  loadContainer = defaultContainerLoader,
  createLayout = createKenneyCityLayout,
  fetchBuildingPresentation = (product) =>
    fetchVerifiedKenneyBuildingPresentation({
      presentation: product.buildingPresentation,
      manifestUrl,
      baseUrl,
      releaseId: semantic.releaseId,
      tileId: product.tileId,
      origin: semantic.coordinateSystem.origin,
      fetchImpl,
      cryptoImpl,
    }),
  createObjectUrl = (blob) => globalThis.URL.createObjectURL(blob),
  revokeObjectUrl = (url) => globalThis.URL.revokeObjectURL(url),
  loadSkyDome = defaultSkyLayerLoader,
  presentationRoot = null,
}) {
  if (
    !scene ||
    !Array.isArray(semantic?.features) ||
    typeof baseUrl !== "string" ||
    typeof cryptoImpl?.subtle?.digest !== "function" ||
    typeof loadCatalogue !== "function" ||
    typeof fetchAsset !== "function" ||
    typeof loadContainer !== "function" ||
    typeof createLayout !== "function" ||
    typeof fetchBuildingPresentation !== "function" ||
    typeof createObjectUrl !== "function" ||
    typeof revokeObjectUrl !== "function" ||
    typeof loadSkyDome !== "function" ||
    (presentationRoot !== null && typeof presentationRoot !== "object")
  ) {
    throw new Error("The Kenney city presentation ports are invalid.");
  }

  const streamsCanonicalBuildings =
    semantic.presentation?.canonicalBuildingShells ===
    "replace-streamed-kenney-v1";
  if (streamsCanonicalBuildings && typeof manifestUrl !== "string") {
    throw new Error(
      "Streamed Kenney building presentation requires a manifest URL.",
    );
  }

  const catalogue = validateRuntimeCatalogue(
    await loadCatalogue({ baseUrl }),
    baseUrl,
  );
  const assetBounds = layoutAssetBounds(catalogue);
  const layout = createLayout({
    features: semantic.features,
    assetBounds,
    includeBuildingInstances: !streamsCanonicalBuildings,
  });
  if (!Array.isArray(layout)) {
    throw new Error("The Kenney city layout is invalid.");
  }
  const resolvedLayout = layout.map((instance) => ({
    instance,
    asset: resolveCatalogueAsset(catalogue, instance?.assetId),
  }));
  const streamedBuildingModels = streamsCanonicalBuildings
    ? KENNEY_ALL_BUILDING_ASSET_IDS.filter(
        (assetId) => assetBounds[assetId],
      ).map((assetId) => resolveCatalogueAsset(catalogue, assetId))
    : [];
  const initialModels = [
    ...new Map(resolvedLayout.map(({ asset }) => [asset.id, asset])).values(),
  ].sort((left, right) => left.id.localeCompare(right.id, "en"));
  const requiredDependencies = [
    ...new Set(
      [...initialModels, ...streamedBuildingModels].flatMap(
        ({ dependencies }) => dependencies,
      ),
    ),
  ]
    .map((dependencyId) => catalogue.assetsById[dependencyId])
    .sort((left, right) => left.id.localeCompare(right.id, "en"));
  const natureInstanceCount = resolvedLayout.filter(({ asset }) =>
    asset.id.startsWith("nature:"),
  ).length;
  const retainCanonicalBuildingShells =
    semantic.presentation?.canonicalBuildingShells === "retain";
  const skyDescriptor =
    catalogue.assetsById[KENNEY_DAY_SKYBOX_ASSET_ID] ?? null;
  if (skyDescriptor && skyDescriptor.mediaType !== PNG_MEDIA_TYPE) {
    throw new Error("The Kenney daylight sky descriptor is invalid.");
  }

  const templateContainers = new Map();
  const dependencyObjectUrls = new Map();
  const ownedObjectUrls = new Set();
  const roots = new Set();
  const streamedTileInstances = new Map();
  const streamedBuildingInstances = new Map();
  const replacedProceduralMeshes = new Set();
  const overviewHiddenProceduralMeshes = new Set();
  let skyDome = null;
  let skyState = skyDescriptor ? "loading" : "unavailable";
  let presentationMode = "overview";
  let buildingPresentationErrorCount = 0;
  let disposed = false;
  let templateLoadBarrier = Promise.resolve();

  function cleanProceduralMeshes(meshes) {
    for (const mesh of meshes) {
      if (isDisposed(mesh)) meshes.delete(mesh);
    }
  }

  function applyPresentationVisibility() {
    cleanProceduralMeshes(replacedProceduralMeshes);
    cleanProceduralMeshes(overviewHiddenProceduralMeshes);
    for (const root of roots) {
      const isBroadTabletopSurface =
        root.metadata?.vincityPresentationKind === "surface";
      root.setEnabled?.(
        !(presentationMode === "street" && isBroadTabletopSurface),
      );
    }
    for (const mesh of replacedProceduralMeshes) {
      mesh.visibility = 0;
    }
    for (const mesh of overviewHiddenProceduralMeshes) {
      mesh.visibility = presentationMode === "overview" ? 0 : 1;
    }
    if (skyDome) {
      setKenneySkyLayerCameraMode(skyDome, presentationMode);
    }
  }

  function disposeLoaded() {
    disposeBestEffort(skyDome);
    skyDome = null;
    for (const root of roots) disposeBestEffort(root);
    roots.clear();
    streamedTileInstances.clear();
    streamedBuildingInstances.clear();
    for (const container of templateContainers.values()) {
      try {
        disposeContainer(container);
      } catch {
        // Continue releasing all other adapter-owned resources.
      }
    }
    templateContainers.clear();
    replacedProceduralMeshes.clear();
    overviewHiddenProceduralMeshes.clear();
    dependencyObjectUrls.clear();
    for (const objectUrl of ownedObjectUrls) {
      try {
        revokeObjectUrl(objectUrl);
      } catch {
        // Continue revoking the remaining object URLs.
      }
    }
    ownedObjectUrls.clear();
  }

  async function loadVerifiedTemplate(descriptor, bytes) {
    if (disposed) {
      throw new Error("The Kenney city presentation is disposed.");
    }
    const modelDependencies = new Map(
      descriptor.dependencies.map((dependencyId) => {
        const dependency = catalogue.assetsById[dependencyId];
        return [dependency.url, dependencyObjectUrls.get(dependencyId)];
      }),
    );
    const container = await loadContainer(bytes, scene, descriptor, {
      modelUrl: descriptor.url,
      dependencyObjectUrls: modelDependencies,
      textureObjectUrl: modelDependencies.values().next().value ?? null,
    });
    if (
      !container ||
      typeof container.instantiateModelsToScene !== "function" ||
      !Array.isArray(container.rootNodes) ||
      container.rootNodes.length === 0
    ) {
      try {
        disposeContainer(container);
      } catch {
        // The validation failure below remains authoritative.
      }
      throw new Error(`${descriptor.id} did not load as a reusable template.`);
    }
    if (disposed) {
      disposeContainer(container);
      throw new Error("The Kenney city presentation is disposed.");
    }
    templateContainers.set(descriptor.id, container);
    disableTemplateShadows(container);
    return container;
  }

  function ensureTemplates(descriptors) {
    const requested = [
      ...new Map(
        descriptors.map((descriptor) => [descriptor.id, descriptor]),
      ).values(),
    ].sort((left, right) => left.id.localeCompare(right.id, "en"));
    const batch = templateLoadBarrier.then(async () => {
      if (disposed) {
        throw new Error("The Kenney city presentation is disposed.");
      }
      const missing = requested.filter(({ id }) => !templateContainers.has(id));
      const verified = await mapWithBoundedConcurrency(
        missing,
        MAX_CONCURRENT_TEMPLATE_LOADS,
        async (descriptor) => ({
          descriptor,
          bytes: await verifyCatalogueAssetBytes(
            await fetchAsset(descriptor),
            descriptor,
            cryptoImpl,
          ),
        }),
      );
      for (const { descriptor, bytes } of verified) {
        await loadVerifiedTemplate(descriptor, bytes);
      }
    });
    templateLoadBarrier = batch.then(
      () => undefined,
      () => undefined,
    );
    return batch;
  }

  function instantiateResolvedInstances(resolvedInstances, ownedRoots = []) {
    for (const { instance, asset: descriptor } of resolvedInstances) {
      const template = templateContainers.get(descriptor.id);
      if (!template) {
        throw new Error(`${descriptor.id} has no loaded Kenney template.`);
      }
      const instances = template.instantiateModelsToScene(
        (sourceName) => `${instance.instanceId}:${sourceName}`,
        false,
        { doNotInstantiate: false },
      );
      if (
        !Array.isArray(instances?.rootNodes) ||
        instances.rootNodes.length < 1
      ) {
        throw new Error(`${instance.instanceId} could not be instantiated.`);
      }
      for (const root of instances.rootNodes) {
        roots.add(root);
        ownedRoots.push(root);
        configureInstanceRoot(root, instance, presentationRoot);
      }
    }
    return ownedRoots;
  }

  function disposeOwnedRoots(ownedRoots) {
    for (const root of ownedRoots) {
      roots.delete(root);
      disposeBestEffort(root);
    }
    ownedRoots.length = 0;
  }

  function streamedPlacementSignature(placement) {
    return JSON.stringify([
      placement.assetId,
      placement.featureId,
      placement.position.x,
      placement.position.y,
      placement.position.z,
      placement.yawRad,
      placement.uniformScale,
    ]);
  }

  function releaseStreamedInstanceIds(instanceIds) {
    for (const instanceId of instanceIds) {
      const entry = streamedBuildingInstances.get(instanceId);
      if (!entry) continue;
      entry.referenceCount -= 1;
      if (entry.referenceCount > 0) continue;
      streamedBuildingInstances.delete(instanceId);
      disposeOwnedRoots(entry.roots);
    }
    instanceIds.length = 0;
  }

  function acquireStreamedPlacements(placements) {
    const acquiredInstanceIds = [];
    try {
      for (const placement of placements) {
        const signature = streamedPlacementSignature(placement);
        const existing = streamedBuildingInstances.get(placement.instanceId);
        if (existing) {
          if (existing.signature !== signature) {
            throw new Error(
              `Conflicting streamed building placement ${placement.instanceId}.`,
            );
          }
          existing.referenceCount += 1;
          acquiredInstanceIds.push(placement.instanceId);
          continue;
        }
        const descriptor = resolveCatalogueAsset(catalogue, placement.assetId);
        const ownedRoots = [];
        instantiateResolvedInstances(
          [{ instance: placement, asset: descriptor }],
          ownedRoots,
        );
        streamedBuildingInstances.set(placement.instanceId, {
          referenceCount: 1,
          roots: ownedRoots,
          signature,
        });
        acquiredInstanceIds.push(placement.instanceId);
      }
      return acquiredInstanceIds;
    } catch (caught) {
      releaseStreamedInstanceIds(acquiredInstanceIds);
      throw caught;
    }
  }

  try {
    const [verifiedDependencies, verifiedSky] = await Promise.all([
      mapWithBoundedConcurrency(
        requiredDependencies,
        MAX_CONCURRENT_TEMPLATE_LOADS,
        async (dependency) => ({
          dependency,
          bytes: await verifyCatalogueAssetBytes(
            await fetchAsset(dependency),
            dependency,
            cryptoImpl,
          ),
        }),
      ),
      skyDescriptor
        ? Promise.resolve()
            .then(async () =>
              verifyCatalogueAssetBytes(
                await fetchAsset(skyDescriptor),
                skyDescriptor,
                cryptoImpl,
              ),
            )
            .then(
              (bytes) => ({ bytes, error: null }),
              (error) => ({ bytes: null, error: normalizedError(error) }),
            )
        : Promise.resolve(null),
    ]);
    for (const { dependency, bytes } of verifiedDependencies) {
      const objectUrl = createObjectUrl(
        new Blob([bytes], { type: dependency.mediaType }),
      );
      if (typeof objectUrl !== "string" || objectUrl.length < 1) {
        throw new Error(
          `${dependency.id} did not produce a usable object URL.`,
        );
      }
      ownedObjectUrls.add(objectUrl);
      dependencyObjectUrls.set(dependency.id, objectUrl);
    }

    let skyDomeResultPromise = Promise.resolve({ dome: null, error: null });
    if (skyDescriptor && verifiedSky?.bytes) {
      const objectUrl = createObjectUrl(
        new Blob([verifiedSky.bytes], { type: skyDescriptor.mediaType }),
      );
      if (typeof objectUrl !== "string" || objectUrl.length < 1) {
        skyState = "error";
      } else {
        ownedObjectUrls.add(objectUrl);
        skyDomeResultPromise = Promise.resolve()
          .then(() => loadSkyDome(objectUrl, scene, skyDescriptor))
          .then(
            (dome) => ({ dome, error: null }),
            (error) => ({ dome: null, error: normalizedError(error) }),
          );
      }
    } else if (verifiedSky?.error) {
      skyState = "error";
    }

    await ensureTemplates(initialModels);

    const skyDomeResult = await skyDomeResultPromise;
    if (
      skyDomeResult.dome &&
      typeof skyDomeResult.dome.dispose === "function"
    ) {
      skyDome = skyDomeResult.dome;
      skyState = "ready";
    } else if (skyDescriptor) {
      skyState = "error";
    }

    instantiateResolvedInstances(resolvedLayout);
    applyPresentationVisibility();
  } catch (caught) {
    disposeLoaded();
    throw normalizedError(caught);
  }

  function snapshot() {
    return Object.freeze({
      schemaVersion: 1,
      state: disposed ? "disposed" : "ready",
      commit: KENNEY_CITY_KIT_COMMIT,
      instanceCount: roots.size,
      ...(streamsCanonicalBuildings
        ? {
            streamedBuildingInstanceCount: streamedBuildingInstances.size,
            streamedBuildingFeatureCount: [
              ...streamedTileInstances.values(),
            ].reduce((count, entry) => count + entry.featureCount, 0),
            buildingPresentationErrorCount,
            buildingReplacementMode: "streamed-per-tile",
          }
        : {}),
      natureInstanceCount: disposed ? 0 : natureInstanceCount,
      skyState: disposed ? "disposed" : skyState,
      templateCount: templateContainers.size,
      visualGridCellM: KENNEY_VISUAL_GRID_CELL_M,
      mode: presentationMode,
    });
  }

  return Object.freeze({
    getSnapshot: snapshot,
    prepareRenderTile(container, product = null) {
      if (disposed) {
        throw new Error("The Kenney city presentation is disposed.");
      }
      if (!Array.isArray(container?.meshes)) {
        throw new Error("A render tile has no Babylon mesh catalogue.");
      }
      cleanProceduralMeshes(replacedProceduralMeshes);
      cleanProceduralMeshes(overviewHiddenProceduralMeshes);
      const tileReplacedMeshes = [];
      const tileOverviewMeshes = [];
      for (const mesh of container.meshes) {
        mesh.receiveShadows = false;
        const materialName = mesh?.material?.name;
        if (OVERVIEW_HIDDEN_PROCEDURAL_MATERIALS.has(materialName)) {
          overviewHiddenProceduralMeshes.add(mesh);
          tileOverviewMeshes.push(mesh);
          mesh.visibility = presentationMode === "overview" ? 0 : 1;
        }
      }

      const cleanupTrackedMeshes = () => {
        for (const mesh of tileReplacedMeshes) {
          replacedProceduralMeshes.delete(mesh);
        }
        for (const mesh of tileOverviewMeshes) {
          overviewHiddenProceduralMeshes.delete(mesh);
        }
      };

      if (!streamsCanonicalBuildings) {
        for (const mesh of container.meshes) {
          if (
            !retainCanonicalBuildingShells &&
            REPLACED_PROCEDURAL_MATERIALS.has(mesh?.material?.name)
          ) {
            replacedProceduralMeshes.add(mesh);
            tileReplacedMeshes.push(mesh);
            mesh.visibility = 0;
          }
        }
        return cleanupTrackedMeshes;
      }

      return (async () => {
        const tileInstanceIds = [];
        try {
          if (
            !product ||
            typeof product.residencyKey !== "string" ||
            !product.buildingPresentation ||
            streamedTileInstances.has(product.residencyKey)
          ) {
            throw new Error(
              "A streamed render tile has no unique building-presentation reference.",
            );
          }
          const document = await fetchBuildingPresentation(product);
          await ensureTemplates(
            [...new Set(document.placements.map(({ assetId }) => assetId))].map(
              (assetId) => resolveCatalogueAsset(catalogue, assetId),
            ),
          );
          tileInstanceIds.push(
            ...acquireStreamedPlacements(document.placements),
          );
          streamedTileInstances.set(product.residencyKey, {
            instanceIds: tileInstanceIds,
            featureCount: document.canonicalFeatureCount,
          });
          for (const mesh of container.meshes) {
            if (
              REPLACED_PROCEDURAL_BUILDING_MATERIALS.has(mesh?.material?.name)
            ) {
              replacedProceduralMeshes.add(mesh);
              tileReplacedMeshes.push(mesh);
              mesh.visibility = 0;
            }
          }
          applyPresentationVisibility();
          let released = false;
          return () => {
            if (released) return;
            released = true;
            cleanupTrackedMeshes();
            streamedTileInstances.delete(product.residencyKey);
            releaseStreamedInstanceIds(tileInstanceIds);
          };
        } catch (caught) {
          buildingPresentationErrorCount += 1;
          if (typeof product?.residencyKey === "string") {
            streamedTileInstances.delete(product.residencyKey);
          }
          releaseStreamedInstanceIds(tileInstanceIds);
          cleanupTrackedMeshes();
          // A schema-4 release owns presentation-sized gameplay collision.
          // Reject this candidate tile so the streamer retains its prior
          // resident tile rather than exposing larger canonical shells that
          // would disagree with the immutable gameplay-solid footprints.
          console.error(
            "Vincity rejected a render tile whose building presentation failed.",
            normalizedError(caught),
          );
          throw normalizedError(caught);
        }
      })();
    },
    setMode(mode) {
      if (!["overview", "street"].includes(mode)) {
        throw new Error(`Unknown Kenney presentation mode: ${mode}.`);
      }
      presentationMode = mode;
      applyPresentationVisibility();
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      disposeLoaded();
      return snapshot();
    },
  });
}
