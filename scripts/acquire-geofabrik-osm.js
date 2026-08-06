#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const MAX_OUTPUT_ELEMENTS = 50_000;
const DEFAULT_PADDING_DEGREES = 0.02;
const EXTRACTION_RECIPE = "vincity-geofabrik-pbf-extractor@1.1.0";
const RELEVANT_NODE_TAGS = [
  "amenity",
  "name",
  "name:en",
  "name:vi",
  "natural",
  "shop",
  "tourism",
];
const RELEVANT_WAY_TAGS = [
  "addr:housenumber",
  "addr:street",
  "amenity",
  "building",
  "building:levels",
  "height",
  "highway",
  "landuse",
  "lanes",
  "leisure",
  "name",
  "name:en",
  "name:vi",
  "natural",
  "roof:shape",
  "shop",
  "surface",
  "tourism",
  "water",
  "waterway",
  "width",
];
const RELEVANT_RELATION_TAGS = [...RELEVANT_WAY_TAGS, "type"];

function fail(message) {
  const error = new Error(message);
  error.code = "invalid_geofabrik_acquisition";
  throw error;
}

function parseArguments(arguments_) {
  const values = new Map();
  for (let index = 0; index < arguments_.length; index += 2) {
    const key = arguments_[index];
    const value = arguments_[index + 1];
    if (!key?.startsWith("--") || value === undefined) {
      fail(
        "Usage: node scripts/acquire-geofabrik-osm.js --input <pbf> --output <json> --metadata <json> --bounds <west,south,east,north> --source-url <url> --source-sha256 <digest> --acquired-at <RFC3339>.",
      );
    }
    if (values.has(key)) fail(`Duplicate acquisition argument ${key}.`);
    values.set(key, value);
  }
  const required = [
    "--input",
    "--output",
    "--metadata",
    "--bounds",
    "--source-url",
    "--source-sha256",
    "--acquired-at",
  ];
  for (const key of required) {
    if (!values.has(key)) fail(`Missing acquisition argument ${key}.`);
  }
  const bounds = values
    .get("--bounds")
    .split(",")
    .map((value) => Number(value));
  if (
    bounds.length !== 4 ||
    bounds.some((value) => !Number.isFinite(value)) ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3]
  ) {
    fail("Acquisition bounds must be west,south,east,north WGS84 numbers.");
  }
  const sourceSha256 = values.get("--source-sha256");
  if (!/^[a-f0-9]{64}$/.test(sourceSha256)) {
    fail("The Geofabrik source requires an exact lowercase SHA-256 digest.");
  }
  const sourceUrl = values.get("--source-url");
  if (!/^https:\/\/download\.geofabrik\.de\//.test(sourceUrl)) {
    fail("The acquisition source URL must be an HTTPS Geofabrik download.");
  }
  const acquiredAt = values.get("--acquired-at");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(acquiredAt)) {
    fail("Acquisition time must be a UTC RFC 3339 timestamp.");
  }
  return {
    input: path.resolve(values.get("--input")),
    output: path.resolve(PROJECT_ROOT, values.get("--output")),
    metadata: path.resolve(PROJECT_ROOT, values.get("--metadata")),
    bounds,
    sourceUrl,
    sourceSha256,
    acquiredAt,
  };
}

function sha256File(filename) {
  const hash = crypto.createHash("sha256");
  const descriptor = fs.openSync(filename, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead = 0;
    do {
      bytesRead = fs.readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead));
    } while (bytesRead > 0);
  } finally {
    fs.closeSync(descriptor);
  }
  return hash.digest("hex");
}

function insideBounds({ lon, lat }, bounds) {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= bounds[0] &&
    lon <= bounds[2] &&
    lat >= bounds[1] &&
    lat <= bounds[3]
  );
}

function paddedBounds(bounds, padding = DEFAULT_PADDING_DEGREES) {
  return [
    bounds[0] - padding,
    bounds[1] - padding,
    bounds[2] + padding,
    bounds[3] + padding,
  ];
}

function isRelevantNode(tags = {}) {
  return Boolean(
    tags.natural === "tree" || tags.shop || tags.amenity || tags.tourism,
  );
}

function isRelevantWay(tags = {}) {
  return Boolean(
    tags.building ||
    tags.highway ||
    tags.natural === "beach" ||
    tags.natural === "water" ||
    ["wood", "scrub", "grassland"].includes(tags.natural) ||
    tags.water ||
    tags.waterway === "riverbank" ||
    ["park", "garden", "playground"].includes(tags.leisure) ||
    ["grass", "forest", "recreation_ground"].includes(tags.landuse) ||
    tags.shop ||
    tags.amenity ||
    tags.tourism,
  );
}

function isRelevantRelation(tags = {}) {
  return tags.type === "multipolygon" && isRelevantWay(tags);
}

function appendMatchingSegment(ring, segment) {
  const start = ring[0];
  const end = ring.at(-1);
  const segmentStart = segment[0];
  const segmentEnd = segment.at(-1);
  if (end === segmentStart) return [...ring, ...segment.slice(1)];
  if (end === segmentEnd) {
    return [...ring, ...segment.slice(0, -1).reverse()];
  }
  if (start === segmentEnd) return [...segment.slice(0, -1), ...ring];
  if (start === segmentStart) {
    return [...segment.slice(1).reverse(), ...ring];
  }
  return null;
}

function assembleOuterRings(members, waysById) {
  const segments = members
    .filter(
      ({ type, role }) => type === "way" && (role === "outer" || role === ""),
    )
    .map(({ ref }) => waysById.get(ref)?.refs)
    .filter((refs) => Array.isArray(refs) && refs.length >= 2)
    .map((refs) => [...refs]);
  const rings = [];
  while (segments.length > 0) {
    let ring = segments.shift();
    let joined = true;
    while (ring[0] !== ring.at(-1) && joined) {
      joined = false;
      for (let index = 0; index < segments.length; index += 1) {
        const candidate = appendMatchingSegment(ring, segments[index]);
        if (!candidate) continue;
        ring = candidate;
        segments.splice(index, 1);
        joined = true;
        break;
      }
    }
    if (ring.length >= 4 && ring[0] === ring.at(-1)) rings.push(ring);
  }
  return rings;
}

function ringDoubleArea(points) {
  if (points.length < 4) return 0;
  const { lon: originLon, lat: originLat } = points[0];
  let area = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    area +=
      (current.lon - originLon) * (next.lat - originLat) -
      (next.lon - originLon) * (current.lat - originLat);
  }
  return area;
}

function normalizedHeaderTimestamp(header) {
  const seconds = header?.osmosis_replication_timestamp;
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString().replace(".000Z", "Z");
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function writeAtomic(filename, bytes) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, bytes, { flag: "wx" });
  fs.renameSync(temporary, filename);
}

async function importParser() {
  const parserPath = path.join(
    PROJECT_ROOT,
    "node_modules",
    "osm-pbf-parser-node",
    "parser.js",
  );
  return import(pathToFileURL(parserPath).href);
}

async function acquire(options) {
  const information = fs.statSync(options.input);
  if (!information.isFile() || information.size <= 0) {
    fail("The Geofabrik PBF input must be a nonempty regular file.");
  }
  const actualSourceSha256 = sha256File(options.input);
  if (actualSourceSha256 !== options.sourceSha256) {
    fail("The Geofabrik PBF bytes do not match the supplied SHA-256.");
  }

  const { createOSMStream } = await importParser();
  const padded = paddedBounds(options.bounds);
  const localNodes = new Map();
  const localWays = new Map();
  const pointElements = [];
  const candidateWays = [];
  const relevantRelations = [];
  const requiredNodeIds = new Set();
  let sourceTimestamp = null;

  for await (const item of createOSMStream(options.input, {
    withInfo: false,
    withTags: {
      node: RELEVANT_NODE_TAGS,
      way: RELEVANT_WAY_TAGS,
      relation: RELEVANT_RELATION_TAGS,
    },
  })) {
    if (!item.type) {
      sourceTimestamp ||= normalizedHeaderTimestamp(item);
      continue;
    }
    if (item.type === "node" && insideBounds(item, padded)) {
      localNodes.set(item.id, { lon: item.lon, lat: item.lat });
      if (insideBounds(item, options.bounds) && isRelevantNode(item.tags)) {
        pointElements.push({
          type: "node",
          id: item.id,
          lat: item.lat,
          lon: item.lon,
          tags: item.tags,
        });
      }
      continue;
    }
    if (item.type === "way" && Array.isArray(item.refs)) {
      if (!item.refs.some((id) => localNodes.has(id))) continue;
      localWays.set(item.id, item);
      if (isRelevantWay(item.tags)) candidateWays.push(item);
      continue;
    }
    if (item.type === "relation" && isRelevantRelation(item.tags)) {
      relevantRelations.push(item);
    }
  }

  const candidateRelations = relevantRelations.filter(({ members }) =>
    members?.some(({ type, ref }) => type === "way" && localWays.has(ref)),
  );
  const relationWayIds = new Set(
    candidateRelations.flatMap(({ members }) =>
      members.filter(({ type }) => type === "way").map(({ ref }) => ref),
    ),
  );
  const missingRelationWayIds = new Set(
    [...relationWayIds].filter((id) => !localWays.has(id)),
  );
  if (missingRelationWayIds.size > 0) {
    for await (const item of createOSMStream(options.input, {
      withInfo: false,
      withTags: false,
    })) {
      if (item.type !== "way" || !missingRelationWayIds.has(item.id)) {
        continue;
      }
      localWays.set(item.id, item);
      missingRelationWayIds.delete(item.id);
      if (missingRelationWayIds.size === 0) break;
    }
  }

  for (const way of candidateWays) {
    way.refs.forEach((id) => requiredNodeIds.add(id));
  }
  for (const wayId of relationWayIds) {
    localWays.get(wayId)?.refs.forEach((id) => requiredNodeIds.add(id));
  }

  for (const id of localNodes.keys()) requiredNodeIds.delete(id);
  if (requiredNodeIds.size > 0) {
    for await (const item of createOSMStream(options.input, {
      withInfo: false,
      withTags: false,
    })) {
      if (item.type !== "node" || !requiredNodeIds.has(item.id)) continue;
      localNodes.set(item.id, { lon: item.lon, lat: item.lat });
      requiredNodeIds.delete(item.id);
      if (requiredNodeIds.size === 0) break;
    }
  }

  let incompleteWayCount = 0;
  const wayElements = candidateWays.flatMap((way) => {
    const geometry = way.refs.map((id) => localNodes.get(id));
    if (geometry.some((point) => !point)) {
      incompleteWayCount += 1;
      return [];
    }
    return [
      {
        type: "way",
        id: way.id,
        tags: way.tags,
        geometry,
      },
    ];
  });
  let unsupportedRelationCount = 0;
  const relationElements = candidateRelations.flatMap((relation) => {
    const hasInnerRing = relation.members.some(
      ({ type, role }) => type === "way" && role === "inner",
    );
    const rings = assembleOuterRings(relation.members, localWays);
    if (hasInnerRing || rings.length === 0) {
      unsupportedRelationCount += 1;
      return [];
    }
    const geometries = rings.map((ring) =>
      ring.map((id) => localNodes.get(id)),
    );
    if (
      geometries.some(
        (geometry) =>
          geometry.some((point) => !point) ||
          Math.abs(ringDoubleArea(geometry)) <= Number.EPSILON,
      )
    ) {
      unsupportedRelationCount += 1;
      return [];
    }
    return [
      {
        type: "relation",
        id: relation.id,
        tags: relation.tags,
        ...(geometries.length === 1
          ? { geometry: geometries[0] }
          : { geometries }),
      },
    ];
  });
  const elements = [...pointElements, ...wayElements, ...relationElements].sort(
    (left, right) =>
      left.type === right.type
        ? left.id - right.id
        : left.type.localeCompare(right.type),
  );
  if (elements.length === 0 || elements.length > MAX_OUTPUT_ELEMENTS) {
    fail(
      `The bounded extraction produced ${elements.length} elements; expected 1-${MAX_OUTPUT_ELEMENTS}.`,
    );
  }
  if (incompleteWayCount > 0) {
    fail(
      `The bounded extraction could not resolve ${incompleteWayCount} selected way geometries.`,
    );
  }

  const snapshot = {
    version: 0.6,
    generator: EXTRACTION_RECIPE,
    osm3s: {
      timestamp_osm_base: sourceTimestamp,
      copyright:
        "The data included in this document is from www.openstreetmap.org. The data is made available under ODbL.",
    },
    elements,
  };
  const outputBytes = jsonBytes(snapshot);
  const outputSha256 = crypto
    .createHash("sha256")
    .update(outputBytes)
    .digest("hex");
  const counts = elements.reduce(
    (result, element) => {
      const kind =
        element.type === "node"
          ? "taggedNodes"
          : element.type === "way"
            ? "taggedWays"
            : "taggedRelations";
      result[kind] += 1;
      return result;
    },
    { taggedNodes: 0, taggedWays: 0, taggedRelations: 0 },
  );
  const metadata = {
    schemaVersion: 1,
    dataset: "OpenStreetMap Geofabrik Vietnam",
    source: {
      url: options.sourceUrl,
      bytes: information.size,
      sha256: options.sourceSha256,
      license: "ODbL-1.0",
      attribution: "© OpenStreetMap contributors",
      sourceTimestamp,
      acquiredAt: options.acquiredAt,
    },
    extraction: {
      tool: {
        name: "osm-pbf-parser-node",
        version: "1.1.4",
        license: "MIT",
        homepage: "https://github.com/borisgontar/osm-pbf-parser-node",
      },
      recipe: EXTRACTION_RECIPE,
      bounds: { crs: "EPSG:4326", values: options.bounds },
      paddingDegrees: DEFAULT_PADDING_DEGREES,
      relationHandling: "outer-only-multipolygons-v1",
      unsupportedRelationCount,
      output: {
        path: path.relative(PROJECT_ROOT, options.output),
        bytes: outputBytes.length,
        sha256: outputSha256,
        elements: elements.length,
        counts,
      },
    },
  };
  writeAtomic(options.output, outputBytes);
  writeAtomic(options.metadata, jsonBytes(metadata));
  return metadata;
}

if (require.main === module) {
  acquire(parseArguments(process.argv.slice(2)))
    .then((metadata) => console.log(JSON.stringify(metadata.extraction.output)))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = {
  acquire,
  assembleOuterRings,
  insideBounds,
  isRelevantNode,
  isRelevantRelation,
  isRelevantWay,
  paddedBounds,
  parseArguments,
};
