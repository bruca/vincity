#!/usr/bin/env node
"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { gzipSync } = require("node:zlib");

const projectRoot = path.resolve(__dirname, "..");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function safeOutput(candidate) {
  const resolved = path.resolve(projectRoot, candidate);
  const root = path.join(projectRoot, "data", "world");
  if (!resolved.startsWith(`${root}${path.sep}`) || !resolved.endsWith(".gz")) {
    throw new Error(
      "Normalized Overture output must be a .gz file below data/world/.",
    );
  }
  return resolved;
}

function cleanSource(source) {
  return {
    dataset: source?.dataset ?? null,
    record_id: source?.record_id ?? null,
    update_time: source?.update_time ?? null,
    license: source?.license ?? null,
    confidence: source?.confidence ?? null,
  };
}

function cleanFeature(feature) {
  const properties = feature?.properties ?? {};
  return {
    type: "Feature",
    id: feature.id,
    geometry: feature.geometry,
    properties: {
      sources: Array.isArray(properties.sources)
        ? properties.sources.map(cleanSource)
        : [],
      is_underground: properties.is_underground === true,
      ...(properties.names?.primary
        ? { names: { primary: properties.names.primary } }
        : {}),
      ...(properties.subtype ? { subtype: properties.subtype } : {}),
      ...(properties.class ? { class: properties.class } : {}),
      ...(Number.isFinite(properties.height)
        ? { height: properties.height }
        : {}),
      ...(Number.isFinite(properties.num_floors)
        ? { num_floors: properties.num_floors }
        : {}),
    },
  };
}

function run(inputArgument, outputArgument) {
  if (!inputArgument || !outputArgument) {
    throw new Error(
      "Usage: node scripts/normalize-overture-buildings.js <download.geojson> <data/world/release/output.geojson.gz>",
    );
  }
  const input = path.resolve(inputArgument);
  const output = safeOutput(outputArgument);
  const sourceBytes = fs.readFileSync(input);
  const collection = JSON.parse(sourceBytes.toString("utf8"));
  if (
    collection?.type !== "FeatureCollection" ||
    !Array.isArray(collection.features)
  ) {
    throw new Error("Overture input must be a GeoJSON FeatureCollection.");
  }
  const normalized = {
    type: "FeatureCollection",
    features: collection.features
      .map(cleanFeature)
      .sort((left, right) => String(left.id).localeCompare(String(right.id))),
  };
  const normalizedJson = Buffer.from(JSON.stringify(normalized), "utf8");
  const outputBytes = gzipSync(normalizedJson, { level: 9, mtime: 0 });
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, outputBytes);
  console.log(
    JSON.stringify({
      input: { bytes: sourceBytes.length, sha256: sha256(sourceBytes) },
      output: {
        path: path.relative(projectRoot, output),
        bytes: outputBytes.length,
        sha256: sha256(outputBytes),
      },
      features: normalized.features.length,
      recipe: "vincity-overture-buildings-normalizer@1.0.0",
    }),
  );
}

if (require.main === module) {
  try {
    run(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { run };
