#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function normalizeKenneySceneRoot(source, destination) {
  const bytes = fs.readFileSync(source);
  if (
    bytes.length < 24 ||
    bytes.toString("ascii", 0, 4) !== "glTF" ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length ||
    bytes.toString("ascii", 16, 20) !== "JSON"
  ) {
    throw new Error(
      "Kenney scene-root normalization requires a valid GLB 2 file.",
    );
  }
  const jsonLength = bytes.readUInt32LE(12);
  const jsonStart = 20;
  const jsonEnd = jsonStart + jsonLength;
  const jsonText = bytes.subarray(jsonStart, jsonEnd).toString("utf8");
  const sceneNeedle = '"scenes":[{"nodes":[1]}]';
  const sceneReplacement = '"scenes":[{"nodes":[0]}]';
  const firstIndex = jsonText.indexOf(sceneNeedle);
  if (firstIndex < 0 || jsonText.indexOf(sceneNeedle, firstIndex + 1) >= 0) {
    throw new Error(
      "Kenney GLB must contain exactly one known invalid scene root.",
    );
  }
  const document = JSON.parse(jsonText);
  if (
    document.scenes?.length !== 1 ||
    document.scenes[0]?.nodes?.length !== 1 ||
    document.scenes[0].nodes[0] !== 1 ||
    document.nodes?.[0]?.children?.length !== 1 ||
    document.nodes[0].children[0] !== 1
  ) {
    throw new Error(
      "Kenney GLB does not match the reviewed scene-root defect.",
    );
  }
  const normalized = Buffer.from(bytes);
  normalized.write(
    sceneReplacement,
    jsonStart + firstIndex,
    Buffer.byteLength(sceneReplacement),
    "utf8",
  );
  const normalizedDocument = JSON.parse(
    normalized.subarray(jsonStart, jsonEnd).toString("utf8"),
  );
  if (normalizedDocument.scenes[0].nodes[0] !== 0) {
    throw new Error("Kenney GLB scene-root normalization failed.");
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, normalized, { flag: "wx" });
  return normalized;
}

if (require.main === module) {
  if (process.argv.length !== 4) {
    throw new Error(
      "Usage: node scripts/normalize-kenney-scene-root.js <source.glb> <destination.glb>",
    );
  }
  normalizeKenneySceneRoot(
    path.resolve(process.argv[2]),
    path.resolve(process.argv[3]),
  );
}

module.exports = { normalizeKenneySceneRoot };
