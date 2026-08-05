"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const jpeg = require("jpeg-js");

const projectRoot = path.resolve(__dirname, "../..");
const jobPath = path.join(
  projectRoot,
  "data/world/nha-trang-core-v1/jobs/downtown-preview.json",
);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function syntheticStreetJpeg({
  width = 96,
  height = 72,
  facade = [196, 142, 92],
  accent = [76, 132, 146],
  openings = [34, 48, 58],
} = {}) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      let color;
      if (y < Math.floor(height * 0.2)) {
        color = [124, 177, 218];
      } else {
        const inOpening =
          y > Math.floor(height * 0.32) &&
          y < Math.floor(height * 0.82) &&
          x % 24 >= 5 &&
          x % 24 <= 15 &&
          y % 20 >= 4 &&
          y % 20 <= 12;
        const inAccent = x % 24 < 3 || y % 20 < 2;
        color = inOpening ? openings : inAccent ? accent : facade;
      }
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = 255;
    }
  }
  return Buffer.from(jpeg.encode({ data, width, height }, 88).data);
}

let basePackPromise;

async function baseWorldPack() {
  if (!basePackPromise) {
    basePackPromise = (async () => {
      const { buildWorldPack } =
        await import("../../src/world/build/worldBuilder.mjs");
      const job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
      const sourceBytes = fs.readFileSync(
        path.join(projectRoot, job.source.path),
      );
      const buildingSourceBytes = job.buildingSource
        ? fs.readFileSync(path.join(projectRoot, job.buildingSource.path))
        : null;
      return buildWorldPack({ job, sourceBytes, buildingSourceBytes });
    })();
  }
  return basePackPromise;
}

function artifactBytes(worldPack, artifactId) {
  const descriptor = worldPack.manifest.artifacts.find(
    ({ id }) => id === artifactId,
  );
  if (!descriptor) throw new Error(`Missing test artifact ${artifactId}.`);
  const asset = worldPack.assets.find(
    ({ path: assetPath }) => assetPath === descriptor.url,
  );
  if (!asset) throw new Error(`Missing test bytes for ${artifactId}.`);
  return asset.bytes;
}

function semanticScene(worldPack) {
  return JSON.parse(
    artifactBytes(worldPack, "semantic-scene").toString("utf8"),
  );
}

function kartaViewApiItem({
  id = "42001",
  longitude = 109.197,
  latitude = 12.24075,
  heading = 0,
  fieldOfView = 90,
  shotDate = "2026-08-01 12:00:00",
  imageUrl = `https://cdn.kartaview.org/1/2/${id}.jpg`,
  status = "active",
  visibility = "public",
  processingStatus = "FINISHED",
  processingResult = "BLURRED",
  countryCode = "VN",
} = {}) {
  return {
    id,
    lng: String(longitude),
    lat: String(latitude),
    heading: String(heading),
    fieldOfView: String(fieldOfView),
    shotDate,
    imageLthUrl: imageUrl,
    status,
    visibility,
    autoImgProcessingStatus: processingStatus,
    autoImgProcessingResult: processingResult,
    sequence: { countryCode },
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

module.exports = {
  artifactBytes,
  baseWorldPack,
  clone,
  kartaViewApiItem,
  semanticScene,
  sha256,
  syntheticStreetJpeg,
};
