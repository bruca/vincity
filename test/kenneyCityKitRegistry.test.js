const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const KIT_ROOT = path.resolve(
  __dirname,
  "../src/client/public/vendor/kenney/starter-kit-city-builder",
);
const REGISTRY_PATH = path.join(KIT_ROOT, "asset-registry.json");
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function listFiles(root, relative = "") {
  return fs
    .readdirSync(path.join(root, relative), { withFileTypes: true })
    .flatMap((entry) => {
      const child = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) {
        return listFiles(root, child);
      }
      assert.equal(entry.isFile(), true, `${child} must be a regular file`);
      return [child];
    })
    .sort();
}

function readGlbJson(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4), "glTF");
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.byteLength);
  const jsonLength = bytes.readUInt32LE(12);
  assert.equal(bytes.toString("ascii", 16, 20), "JSON");
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
}

function readPngDimensions(bytes) {
  assert.deepEqual(
    bytes.subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  assert.equal(bytes.toString("ascii", 12, 16), "IHDR");
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes[24],
    colorType: bytes[25] === 6 ? "rgba" : `png-color-type-${bytes[25]}`,
  };
}

test("the vendored Kenney kit is pinned to exact CC0 source evidence", () => {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));

  assert.equal(registry.schemaVersion, 1);
  assert.equal(
    registry.source.repositoryUrl,
    "https://github.com/KenneyNL/Starter-Kit-City-Builder",
  );
  assert.equal(
    registry.source.commitSha,
    "4535092b740b378b700efd9df9e27a631815b84a",
  );
  assert.equal(
    registry.source.treeSha,
    "528433a6580c8f48c9a1fcd7ddcae251a6f75c00",
  );
  assert.equal(registry.source.acquiredOn, "2026-08-03");
  assert.equal(registry.rights.assets.licenseId, "CC0-1.0");
  assert.deepEqual(registry.rights.assets.permissions, {
    commercialUse: true,
    modify: true,
    redistribute: true,
    offlineCache: true,
  });

  const evidence = registry.rights.assets.evidence;
  const evidenceBytes = fs.readFileSync(path.join(KIT_ROOT, evidence.path));
  assert.equal(evidenceBytes.byteLength, evidence.bytes);
  assert.equal(sha256(evidenceBytes), evidence.sha256);
  assert.equal(
    evidenceBytes.toString("utf8").includes(evidence.statement),
    true,
  );

  const softwareRights = registry.rights.upstreamSoftware;
  const licenseBytes = fs.readFileSync(
    path.join(KIT_ROOT, softwareRights.licenseTextPath),
  );
  assert.equal(softwareRights.licenseId, "MIT");
  assert.equal(softwareRights.upstreamCodeIncluded, false);
  assert.equal(softwareRights.runtimeDependency, false);
  assert.equal(licenseBytes.byteLength, softwareRights.licenseTextBytes);
  assert.equal(sha256(licenseBytes), softwareRights.licenseTextSha256);
});

test("every checked-in runtime asset matches its registered bytes and bounds", () => {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
  const modelAssets = registry.assets.filter(
    (asset) => asset.mediaType === "model/gltf-binary",
  );
  const textureAssets = registry.assets.filter(
    (asset) => asset.mediaType === "image/png",
  );

  assert.equal(registry.assets.length, 16);
  assert.equal(modelAssets.length, 15);
  assert.equal(textureAssets.length, 1);
  assert.equal(registry.usage.geographicTruth, false);
  assert.equal(registry.usage.collision, "none");

  const ids = new Set();
  const assetPaths = new Set();
  for (const asset of registry.assets) {
    assert.equal(ids.has(asset.id), false, `duplicate asset id ${asset.id}`);
    assert.equal(
      assetPaths.has(asset.path),
      false,
      `duplicate asset path ${asset.path}`,
    );
    ids.add(asset.id);
    assetPaths.add(asset.path);

    assert.match(asset.sha256, SHA256_PATTERN);
    assert.equal(path.posix.normalize(asset.path), asset.path);
    assert.equal(path.posix.isAbsolute(asset.path), false);
    assert.equal(asset.path.startsWith("../"), false);
    assert.equal(asset.geographicTruth, false);
    assert.equal(asset.collision, "none");

    const bytes = fs.readFileSync(path.join(KIT_ROOT, asset.path));
    assert.equal(bytes.byteLength, asset.bytes, asset.path);
    assert.equal(sha256(bytes), asset.sha256, asset.path);

    if (asset.mediaType === "model/gltf-binary") {
      assert.deepEqual(asset.dependencies, ["colormap"]);
      const gltf = readGlbJson(bytes);
      assert.equal(gltf.animations, undefined, `${asset.path} has animation`);
      assert.equal(gltf.skins, undefined, `${asset.path} has skin data`);
      assert.equal(gltf.cameras, undefined, `${asset.path} has cameras`);
      assert.equal(gltf.meshes.length, 1);
      assert.equal(gltf.meshes[0].primitives.length, 1);
      const positionAccessorIndex =
        gltf.meshes[0].primitives[0].attributes.POSITION;
      const positionAccessor = gltf.accessors[positionAccessorIndex];
      assert.deepEqual(asset.bounds, {
        coordinateSpace: "model-local",
        units: "upstream-grid-unit",
        min: positionAccessor.min,
        max: positionAccessor.max,
      });
      assert.deepEqual(
        gltf.images.map((image) => image.uri),
        ["Textures/colormap.png"],
      );
    }
  }

  const texture = textureAssets[0];
  const textureBytes = fs.readFileSync(path.join(KIT_ROOT, texture.path));
  assert.equal(texture.id, "colormap");
  assert.equal(texture.bounds, null);
  assert.deepEqual(readPngDimensions(textureBytes), texture.pixelDimensions);
});

test("the vendored kit contains no upstream executable or sample extras", () => {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
  const expectedFiles = [
    "LICENSE.md",
    "UPSTREAM_README.md",
    "asset-registry.json",
    ...registry.assets.map((asset) => asset.path),
  ].sort();

  assert.deepEqual(listFiles(KIT_ROOT), expectedFiles);
  assert.equal(
    expectedFiles.some((file) =>
      /\.(?:gd|godot|res|tscn|tres|uid)$/u.test(file),
    ),
    false,
  );
  assert.equal(
    expectedFiles.some((file) => file.includes("sample map")),
    false,
  );
});

test("the browser loader admits only descriptors from the pinned registry", async () => {
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
  const { KENNEY_CITY_KIT_ASSETS, KENNEY_CITY_KIT_COMMIT } =
    await import("../src/client/babylonKenneyCityKit.mjs");
  const registeredById = new Map(
    registry.assets.map((descriptor) => [descriptor.id, descriptor]),
  );

  assert.equal(KENNEY_CITY_KIT_COMMIT, registry.source.commitSha);
  assert.equal(
    KENNEY_CITY_KIT_ASSETS.length,
    registry.assets.length,
    "the overview loader must admit every exact cosmetic template in the pinned registry",
  );
  for (const admitted of KENNEY_CITY_KIT_ASSETS) {
    const registered = registeredById.get(admitted.id);
    assert.ok(registered, `${admitted.id} is absent from the source registry`);
    assert.deepEqual(admitted, {
      id: registered.id,
      path: registered.path,
      mediaType: registered.mediaType,
      bytes: registered.bytes,
      sha256: registered.sha256,
    });
  }
});
