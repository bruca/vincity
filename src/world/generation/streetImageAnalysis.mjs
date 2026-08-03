// @ts-check

import { createHash } from "node:crypto";
import jpeg from "jpeg-js";
import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";

export const STREET_IMAGE_ANALYSIS_LIMITS = deepFreeze({
  maximumSourceBytes: 8 * 1024 * 1024,
  maximumResolutionMegapixels: 12,
  maximumDecoderMemoryMiB: 64,
  maximumSampleCount: 48_000,
});

const SHA256_PATTERN = /^[a-f0-9]{64}$/;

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

function luminance([red, green, blue]) {
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function saturation(color) {
  const maximum = Math.max(...color);
  const minimum = Math.min(...color);
  return maximum === 0 ? 0 : (maximum - minimum) / maximum;
}

function colorDistance(left, right) {
  return Math.sqrt(
    (left[0] - right[0]) ** 2 +
      (left[1] - right[1]) ** 2 +
      (left[2] - right[2]) ** 2,
  );
}

function clampChannel(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function mix(left, right, amount) {
  return left.map((value, index) =>
    clampChannel(value * (1 - amount) + right[index] * amount),
  );
}

function muteFacadeColor(color) {
  const brightness = luminance(color);
  let result = color;
  if (saturation(result) > 0.5) result = mix(result, [145, 145, 145], 0.32);
  if (brightness < 62) result = mix(result, [205, 198, 184], 0.38);
  if (brightness > 224) result = mix(result, [135, 132, 126], 0.26);
  return result.map(clampChannel);
}

function isLikelySky(color, verticalRatio) {
  const [red, green, blue] = color;
  return (
    verticalRatio < 0.48 &&
    blue > 135 &&
    blue > red * 1.13 &&
    blue > green * 1.05
  );
}

function isLikelyVegetation(color) {
  const [red, green, blue] = color;
  return green > 72 && green > red * 1.2 && green > blue * 1.12;
}

function isLikelySkin(color) {
  const [red, green, blue] = color;
  return (
    red > 92 &&
    green > 38 &&
    blue > 18 &&
    red > green &&
    green > blue &&
    red - blue > 35
  );
}

function quantizedKey([red, green, blue]) {
  return `${red >> 4}:${green >> 4}:${blue >> 4}`;
}

function bucketColor(bucket) {
  return bucket.sum.map((value) => clampChannel(value / bucket.count));
}

function selectPalette(buckets, fallback) {
  const ranked = [...buckets.values()].sort(
    (left, right) =>
      right.count - left.count || left.key.localeCompare(right.key),
  );
  const usable = ranked.map(bucketColor).filter((color) => {
    const light = luminance(color);
    return light >= 42 && light <= 232 && !isLikelyVegetation(color);
  });
  const facade = muteFacadeColor(usable[0] || fallback);
  const accent = muteFacadeColor(
    usable.find((color) => colorDistance(color, facade) >= 48) ||
      mix(
        facade,
        luminance(facade) > 130 ? [63, 79, 86] : [224, 211, 184],
        0.48,
      ),
  );
  const openings = mix(
    facade,
    luminance(facade) > 105 ? [29, 48, 57] : [191, 211, 215],
    0.68,
  );
  return { facade, accent, openings };
}

function validateBytes(value, expectedSha256) {
  if (!(value instanceof Uint8Array)) {
    fail("invalid_street_image", "Street-image input must be byte data.");
  }
  const bytes = Buffer.from(value);
  if (
    bytes.length < 4 ||
    bytes.length > STREET_IMAGE_ANALYSIS_LIMITS.maximumSourceBytes ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes.at(-2) !== 0xff ||
    bytes.at(-1) !== 0xd9
  ) {
    fail(
      "invalid_street_image",
      "Street-image analysis accepts complete JPEG files no larger than 8 MiB.",
    );
  }
  if (!SHA256_PATTERN.test(expectedSha256 || "")) {
    fail(
      "invalid_street_image_digest",
      "Street images require an exact SHA-256 digest.",
    );
  }
  if (sha256(bytes) !== expectedSha256) {
    fail(
      "street_image_digest_mismatch",
      "Street-image bytes do not match their source record.",
    );
  }
  return bytes;
}

/**
 * Reduce a licensed JPEG to non-reconstructive visual cues. No source pixels,
 * EXIF, text, faces, plates, coordinates, or logos are returned. The resulting
 * palette is deliberately muted and may guide generic procedural art only.
 */
export function analyzeLicensedStreetImage({
  bytes: inputBytes,
  sha256: expectedSha256,
}) {
  const bytes = validateBytes(inputBytes, expectedSha256);
  let decoded;
  try {
    decoded = jpeg.decode(bytes, {
      useTArray: true,
      formatAsRGBA: true,
      tolerantDecoding: false,
      maxResolutionInMP:
        STREET_IMAGE_ANALYSIS_LIMITS.maximumResolutionMegapixels,
      maxMemoryUsageInMB: STREET_IMAGE_ANALYSIS_LIMITS.maximumDecoderMemoryMiB,
    });
  } catch {
    fail(
      "street_image_decode_failed",
      "The licensed street image could not be decoded safely.",
    );
  }
  if (
    !Number.isSafeInteger(decoded?.width) ||
    !Number.isSafeInteger(decoded?.height) ||
    decoded.width < 32 ||
    decoded.height < 32 ||
    decoded.width * decoded.height >
      STREET_IMAGE_ANALYSIS_LIMITS.maximumResolutionMegapixels * 1_000_000 ||
    !(decoded.data instanceof Uint8Array) ||
    decoded.data.length !== decoded.width * decoded.height * 4
  ) {
    fail(
      "street_image_decode_failed",
      "The decoded street image has unsafe dimensions.",
    );
  }

  const minX = Math.floor(decoded.width * 0.08);
  const maxX = Math.ceil(decoded.width * 0.92);
  const minY = Math.floor(decoded.height * 0.16);
  const maxY = Math.ceil(decoded.height * 0.9);
  const cropPixels = Math.max(1, (maxX - minX) * (maxY - minY));
  const step = Math.max(
    1,
    Math.ceil(
      Math.sqrt(cropPixels / STREET_IMAGE_ANALYSIS_LIMITS.maximumSampleCount),
    ),
  );
  const buckets = new Map();
  const all = [0, 0, 0];
  let samples = 0;
  let darkSamples = 0;
  let verticalEdge = 0;
  let horizontalEdge = 0;
  let edgeSamples = 0;

  const pixel = (x, y) => {
    const offset = (y * decoded.width + x) * 4;
    return [
      decoded.data[offset],
      decoded.data[offset + 1],
      decoded.data[offset + 2],
    ];
  };

  for (let y = minY; y < maxY; y += step) {
    for (let x = minX; x < maxX; x += step) {
      const color = pixel(x, y);
      const light = luminance(color);
      const verticalRatio = y / decoded.height;
      all[0] += color[0];
      all[1] += color[1];
      all[2] += color[2];
      samples += 1;
      if (light < 78) darkSamples += 1;
      if (
        !isLikelySky(color, verticalRatio) &&
        !isLikelyVegetation(color) &&
        !isLikelySkin(color)
      ) {
        const key = quantizedKey(color);
        const bucket = buckets.get(key) || { key, count: 0, sum: [0, 0, 0] };
        bucket.count += 1;
        bucket.sum[0] += color[0];
        bucket.sum[1] += color[1];
        bucket.sum[2] += color[2];
        buckets.set(key, bucket);
      }
      if (x + step < maxX && y + step < maxY) {
        verticalEdge += Math.abs(light - luminance(pixel(x + step, y)));
        horizontalEdge += Math.abs(light - luminance(pixel(x, y + step)));
        edgeSamples += 1;
      }
    }
  }
  if (samples < 64 || edgeSamples < 32) {
    fail(
      "street_image_decode_failed",
      "The street image has too little analyzable content.",
    );
  }

  const fallback = all.map((value) => clampChannel(value / samples));
  const palette = selectPalette(buckets, fallback);
  const totalEdge = Math.max(1, verticalEdge + horizontalEdge);
  const descriptor = {
    schemaVersion: 1,
    kind: "generic-facade-visual-cues",
    sourceImageSha256: expectedSha256,
    palette,
    facade: {
      verticalRhythm: Number((verticalEdge / totalEdge).toFixed(4)),
      horizontalRhythm: Number((horizontalEdge / totalEdge).toFixed(4)),
      openingRatio: Number(
        Math.max(0.12, Math.min(0.58, darkSamples / samples)).toFixed(4),
      ),
    },
    analysis: {
      id: "vincity-muted-street-image-cues",
      version: "1.0.0",
      sampledPixels: samples,
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      reconstructsSourcePixels: false,
      detectsGeometry: false,
      detectsBusinesses: false,
    },
  };
  return deepFreeze({
    ...descriptor,
    descriptorSha256: sha256(Buffer.from(stableJson(descriptor), "utf8")),
  });
}
