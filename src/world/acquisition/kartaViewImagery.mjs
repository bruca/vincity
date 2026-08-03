// @ts-check

import { createHash } from "node:crypto";
import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";

export const KARTAVIEW_SOURCE_POLICY = deepFreeze({
  providerId: "kartaview",
  sourceRegistryId: "kartaview-street-imagery",
  termsUrl: "https://kartaview.org/terms",
  licenseId: "CC-BY-SA-4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  attribution: "© Grab and KartaView Contributors",
  apiOrigin: "https://api.openstreetcam.org",
  imageOrigin: "https://cdn.kartaview.org",
  maximumDiscoveryBytes: 2 * 1024 * 1024,
  maximumImageBytes: 8 * 1024 * 1024,
  maximumItems: 50,
});

const UTC_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function defineBounds(value) {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    value.some((coordinate) => !Number.isFinite(coordinate))
  ) {
    fail(
      "invalid_street_imagery_bounds",
      "Street imagery bounds must contain four finite numbers.",
    );
  }
  const [minLongitude, minLatitude, maxLongitude, maxLatitude] = value;
  if (
    minLongitude < 108 ||
    maxLongitude > 114 ||
    minLatitude < 0 ||
    maxLatitude > 84 ||
    minLongitude >= maxLongitude ||
    minLatitude >= maxLatitude
  ) {
    fail(
      "invalid_street_imagery_bounds",
      "Street imagery bounds must be an ordered UTM-zone-49 WGS84 bbox.",
    );
  }
  return [...value];
}

function defineObservedAt(value) {
  if (
    !UTC_TIMESTAMP_PATTERN.test(value || "") ||
    !Number.isFinite(Date.parse(value))
  ) {
    fail(
      "invalid_street_imagery_time",
      "Street imagery discovery requires an explicit UTC observation time.",
    );
  }
  return value;
}

function parseNumber(value, minimum, maximum) {
  const number =
    typeof value === "string" && value.trim() ? Number(value) : value;
  return Number.isFinite(number) && number >= minimum && number <= maximum
    ? number
    : null;
}

function normalizedCaptureTime(value, observedAt) {
  if (typeof value !== "string") return null;
  const normalized =
    value.replace(" ", "T").replace(/\.\d+$/, "") +
    (value.includes("Z") ? "" : "Z");
  const timestamp = Date.parse(normalized);
  if (
    !UTC_TIMESTAMP_PATTERN.test(normalized) ||
    !Number.isFinite(timestamp) ||
    timestamp > Date.parse(observedAt)
  ) {
    return null;
  }
  return normalized;
}

function safeImageUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return url.origin === KARTAVIEW_SOURCE_POLICY.imageOrigin &&
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.hash
    ? url.href
    : null;
}

async function boundedResponseBytes(response, maximumBytes, label) {
  const declaredHeader = response.headers?.get?.("content-length");
  const declared =
    typeof declaredHeader === "string" && declaredHeader.trim() !== ""
      ? Number(declaredHeader)
      : null;
  if (
    declared !== null &&
    (!Number.isFinite(declared) || declared <= 0 || declared > maximumBytes)
  ) {
    fail(
      "street_imagery_response_limit_exceeded",
      `${label} exceeds its byte limit.`,
    );
  }
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(value instanceof Uint8Array)) {
          fail(
            "invalid_street_imagery_response",
            `${label} returned invalid bytes.`,
          );
        }
        total += value.byteLength;
        if (total > maximumBytes) {
          await reader.cancel();
          fail(
            "street_imagery_response_limit_exceeded",
            `${label} exceeds its byte limit.`,
          );
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    if (total === 0)
      fail("invalid_street_imagery_response", `${label} is empty.`);
    return Buffer.concat(chunks, total);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > maximumBytes) {
    fail(
      "street_imagery_response_limit_exceeded",
      `${label} exceeds its byte limit.`,
    );
  }
  return bytes;
}

export function createKartaViewDiscoveryUrl(boundsInput, maximumItems = 25) {
  const [minLongitude, minLatitude, maxLongitude, maxLatitude] =
    defineBounds(boundsInput);
  if (
    !Number.isSafeInteger(maximumItems) ||
    maximumItems < 1 ||
    maximumItems > KARTAVIEW_SOURCE_POLICY.maximumItems
  ) {
    fail(
      "invalid_street_imagery_limit",
      "KartaView discovery accepts between 1 and 50 items.",
    );
  }
  const latitude = (minLatitude + maxLatitude) / 2;
  const longitude = (minLongitude + maxLongitude) / 2;
  const northSouthM = (maxLatitude - minLatitude) * 111_320;
  const eastWestM =
    (maxLongitude - minLongitude) *
    111_320 *
    Math.cos((latitude * Math.PI) / 180);
  const radiusM = Math.ceil(Math.hypot(northSouthM, eastWestM) / 2 + 80);
  const url = new URL("/2.0/photo/", KARTAVIEW_SOURCE_POLICY.apiOrigin);
  url.searchParams.set("lat", latitude.toFixed(7));
  url.searchParams.set("lng", longitude.toFixed(7));
  url.searchParams.set(
    "radius",
    String(Math.min(2_000, Math.max(100, radiusM))),
  );
  url.searchParams.set("zoomLevel", "18");
  url.searchParams.set("join", "sequence");
  url.searchParams.set("orderBy", "id");
  url.searchParams.set("orderDirection", "desc");
  url.searchParams.set("itemsPerPage", String(maximumItems));
  url.searchParams.set("page", "1");
  return url.href;
}

function normalizeItem(item, bounds, observedAt) {
  if (!item || typeof item !== "object" || !/^\d{1,20}$/.test(item.id || ""))
    return null;
  const longitude = parseNumber(item.lng, -180, 180);
  const latitude = parseNumber(item.lat, -90, 90);
  if (
    longitude === null ||
    latitude === null ||
    longitude < bounds[0] ||
    longitude > bounds[2] ||
    latitude < bounds[1] ||
    latitude > bounds[3]
  ) {
    return null;
  }
  const capturedAt = normalizedCaptureTime(item.shotDate, observedAt);
  const assetUrl = safeImageUrl(item.imageLthUrl || item.imageThUrl);
  const headingDeg = parseNumber(item.heading, 0, 360);
  const fieldOfViewDeg = parseNumber(
    item.fieldOfView ||
      item.sequence?.fieldOfView ||
      item.sequence?.cameraParameters?.hFoV,
    1,
    360,
  );
  if (
    !capturedAt ||
    !assetUrl ||
    headingDeg === null ||
    fieldOfViewDeg === null ||
    item.status !== "active" ||
    item.visibility !== "public" ||
    item.autoImgProcessingStatus !== "FINISHED" ||
    item.autoImgProcessingResult !== "BLURRED" ||
    item.sequence?.countryCode !== "VN"
  ) {
    return null;
  }
  return deepFreeze({
    providerId: KARTAVIEW_SOURCE_POLICY.providerId,
    itemId: item.id,
    sourceRegistryId: KARTAVIEW_SOURCE_POLICY.sourceRegistryId,
    capturedAt,
    observedAt,
    position: { crs: "EPSG:4326", longitude, latitude },
    headingDeg,
    fieldOfViewDeg,
    providerBlurred: true,
    asset: { mediaType: "image/jpeg", url: assetUrl },
    license: {
      id: KARTAVIEW_SOURCE_POLICY.licenseId,
      url: KARTAVIEW_SOURCE_POLICY.licenseUrl,
      attribution: KARTAVIEW_SOURCE_POLICY.attribution,
      termsUrl: KARTAVIEW_SOURCE_POLICY.termsUrl,
    },
  });
}

/** Discover bounded, public, provider-blurred KartaView JPEG observations. */
export async function discoverKartaViewImagery({
  fetchImpl,
  bounds: boundsInput,
  observedAt,
  maximumItems = 25,
}) {
  if (typeof fetchImpl !== "function") {
    fail(
      "invalid_street_imagery_fetch",
      "KartaView discovery requires a fetch adapter.",
    );
  }
  const bounds = defineBounds(boundsInput);
  const time = defineObservedAt(observedAt);
  const url = createKartaViewDiscoveryUrl(bounds, maximumItems);
  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
    });
  } catch {
    fail(
      "street_imagery_discovery_failed",
      "KartaView discovery was unavailable.",
    );
  }
  if (!response?.ok || response.status !== 200) {
    fail(
      "street_imagery_discovery_failed",
      "KartaView discovery returned an unsuccessful response.",
    );
  }
  const bytes = await boundedResponseBytes(
    response,
    KARTAVIEW_SOURCE_POLICY.maximumDiscoveryBytes,
    "KartaView discovery response",
  );
  let document;
  try {
    document = JSON.parse(bytes.toString("utf8"));
  } catch {
    fail(
      "invalid_street_imagery_response",
      "KartaView discovery did not return valid JSON.",
    );
  }
  if (document?.status?.apiCode === 601 && document?.result === null) {
    return deepFreeze({
      schemaVersion: 1,
      providerId: KARTAVIEW_SOURCE_POLICY.providerId,
      observedAt: time,
      bounds,
      queriedItems: 0,
      admittedItems: 0,
      observations: [],
    });
  }
  if (
    document?.status?.apiCode !== 600 ||
    !Array.isArray(document?.result?.data) ||
    document.result.data.length > maximumItems
  ) {
    fail(
      "invalid_street_imagery_response",
      "KartaView discovery returned an unsupported response shape.",
    );
  }
  const observations = document.result.data
    .map((item) => normalizeItem(item, bounds, time))
    .filter(Boolean)
    .sort((left, right) => left.itemId.localeCompare(right.itemId));
  return deepFreeze({
    schemaVersion: 1,
    providerId: KARTAVIEW_SOURCE_POLICY.providerId,
    observedAt: time,
    bounds,
    queriedItems: document.result.data.length,
    admittedItems: observations.length,
    observations,
  });
}

/** Download one already-admitted thumbnail without retaining its URL in output. */
export async function downloadKartaViewJpeg({ fetchImpl, observation }) {
  if (
    typeof fetchImpl !== "function" ||
    observation?.providerId !== "kartaview"
  ) {
    fail(
      "invalid_street_imagery_fetch",
      "KartaView download requires an admitted observation.",
    );
  }
  const assetUrl = safeImageUrl(observation.asset?.url);
  if (!assetUrl || observation.asset.mediaType !== "image/jpeg") {
    fail(
      "restricted_street_imagery_asset",
      "KartaView image URL is outside the admitted CDN.",
    );
  }
  let response;
  try {
    response = await fetchImpl(assetUrl, {
      method: "GET",
      headers: { accept: "image/jpeg" },
      redirect: "error",
    });
  } catch {
    fail(
      "street_imagery_download_failed",
      "KartaView image download was unavailable.",
    );
  }
  if (!response?.ok || response.status !== 200) {
    fail(
      "street_imagery_download_failed",
      "KartaView image download returned an unsuccessful response.",
    );
  }
  const mediaType = response.headers
    ?.get?.("content-type")
    ?.split(";", 1)[0]
    ?.trim();
  if (mediaType !== "image/jpeg") {
    fail(
      "invalid_street_imagery_response",
      "KartaView image response must be JPEG.",
    );
  }
  const bytes = await boundedResponseBytes(
    response,
    KARTAVIEW_SOURCE_POLICY.maximumImageBytes,
    "KartaView image response",
  );
  if (
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes.at(-2) !== 0xff ||
    bytes.at(-1) !== 0xd9
  ) {
    fail(
      "invalid_street_imagery_response",
      "KartaView image response has an invalid JPEG signature.",
    );
  }
  return Object.freeze({
    bytes,
    mediaType: "image/jpeg",
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
}
