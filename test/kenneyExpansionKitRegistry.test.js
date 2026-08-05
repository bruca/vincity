const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const VENDOR_ROOT = path.resolve(
  __dirname,
  "../src/client/public/vendor/kenney",
);
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

const KIT_CASES = Object.freeze([
  Object.freeze({
    directory: "city-kit-commercial",
    version: "2.1",
    officialPageUrl: "https://kenney.nl/assets/city-kit-commercial",
    downloadUrl:
      "https://kenney.nl/media/pages/assets/city-kit-commercial/a742d900eb-1753115042/kenney_city-kit-commercial_2.1.zip",
    archiveBytes: 4_096_974,
    archiveSha256:
      "f8b09b081c2bb88bcc126e2dec1cb40fd0dad7e7e591b6c26aaefe96fb35276b",
    archiveGlbCount: 41,
    selectedIds: Object.freeze([
      "commercial-building-i",
      "commercial-building-j",
      "commercial-building-k",
      "commercial-building-l",
      "commercial-building-m",
      "commercial-building-n",
      "commercial-building-skyscraper-a",
      "commercial-building-skyscraper-c",
      "commercial-building-skyscraper-e",
    ]),
    textureId: "commercial-colormap",
  }),
  Object.freeze({
    directory: "city-kit-industrial",
    version: "1.0",
    officialPageUrl: "https://kenney.nl/assets/city-kit-industrial",
    downloadUrl:
      "https://kenney.nl/media/pages/assets/city-kit-industrial/5fcb837741-1750838303/kenney_city-kit-industrial_1.0.zip",
    archiveBytes: 3_805_564,
    archiveSha256:
      "99a09ff148056678c0c3b7977ad9dbce55d2f243e06fbfc7c28642accef4dd9e",
    archiveGlbCount: 25,
    selectedIds: Object.freeze([
      "industrial-building-a",
      "industrial-building-b",
      "industrial-building-c",
      "industrial-building-q",
      "industrial-building-r",
      "industrial-building-s",
      "industrial-building-t",
    ]),
    textureId: "industrial-colormap",
  }),
]);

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

function loadKit(kitCase) {
  const root = path.join(VENDOR_ROOT, kitCase.directory);
  return {
    root,
    registry: JSON.parse(
      fs.readFileSync(path.join(root, "asset-registry.json"), "utf8"),
    ),
  };
}

test("the Kenney expansion kits pin official CC0 archive evidence", () => {
  for (const kitCase of KIT_CASES) {
    const { root, registry } = loadKit(kitCase);

    assert.equal(registry.schemaVersion, 1);
    assert.equal(registry.kit.creator, "Kenney");
    assert.equal(registry.kit.version, kitCase.version);
    assert.equal(registry.source.officialPageUrl, kitCase.officialPageUrl);
    assert.equal(registry.source.downloadUrl, kitCase.downloadUrl);
    assert.equal(registry.source.acquiredOn, "2026-08-04");
    assert.equal(registry.source.archive.mediaType, "application/zip");
    assert.equal(registry.source.archive.bytes, kitCase.archiveBytes);
    assert.equal(registry.source.archive.sha256, kitCase.archiveSha256);
    assert.equal(registry.source.archive.includedInRepository, false);
    assert.equal(
      registry.source.archiveInventory.glbModelCount,
      kitCase.archiveGlbCount,
    );
    assert.equal(
      registry.source.archiveInventory.glbModels.length,
      kitCase.archiveGlbCount,
    );
    assert.equal(
      new Set(registry.source.archiveInventory.glbModels).size,
      kitCase.archiveGlbCount,
    );

    const rights = registry.rights.assets;
    assert.equal(rights.licenseId, "CC0-1.0");
    assert.equal(
      rights.licenseUrl,
      "https://creativecommons.org/publicdomain/zero/1.0/",
    );
    assert.equal(rights.attributionRequired, false);
    assert.deepEqual(rights.permissions, {
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
    });

    const evidenceBytes = fs.readFileSync(
      path.join(root, rights.evidence.path),
    );
    assert.equal(evidenceBytes.byteLength, rights.evidence.bytes);
    assert.equal(sha256(evidenceBytes), rights.evidence.sha256);
    for (const statement of rights.evidence.statements) {
      assert.equal(evidenceBytes.toString("utf8").includes(statement), true);
    }
  }
});

test("every selected Kenney expansion asset matches its registry and native bounds", () => {
  for (const kitCase of KIT_CASES) {
    const { root, registry } = loadKit(kitCase);
    const modelAssets = registry.assets.filter(
      (asset) => asset.mediaType === "model/gltf-binary",
    );
    const [texture] = registry.assets.filter(
      (asset) => asset.mediaType === "image/png",
    );

    assert.equal(registry.selection.selectedGlbModelCount, modelAssets.length);
    assert.deepEqual(
      modelAssets.map((asset) => asset.id),
      kitCase.selectedIds,
    );
    assert.equal(texture.id, kitCase.textureId);
    assert.equal(registry.usage.geographicTruth, false);
    assert.equal(registry.usage.collision, "none");
    assert.equal(registry.usage.frontAxis, "+Z");

    const ids = new Set();
    const assetPaths = new Set();
    for (const asset of registry.assets) {
      assert.equal(ids.has(asset.id), false, `duplicate ID ${asset.id}`);
      assert.equal(
        assetPaths.has(asset.path),
        false,
        `duplicate path ${asset.path}`,
      );
      ids.add(asset.id);
      assetPaths.add(asset.path);

      assert.match(asset.sha256, SHA256_PATTERN);
      assert.equal(path.posix.normalize(asset.path), asset.path);
      assert.equal(path.posix.isAbsolute(asset.path), false);
      assert.equal(asset.path.startsWith("../"), false);
      assert.equal(asset.geographicTruth, false);
      assert.equal(asset.collision, "none");

      const bytes = fs.readFileSync(path.join(root, asset.path));
      assert.equal(bytes.byteLength, asset.bytes, asset.path);
      assert.equal(sha256(bytes), asset.sha256, asset.path);

      if (asset.mediaType === "model/gltf-binary") {
        assert.equal(asset.frontAxis, "+Z");
        assert.deepEqual(asset.dependencies, [kitCase.textureId]);
        assert.equal(
          asset.sourceArchivePath,
          `Models/GLB format/${path.posix.basename(asset.path)}`,
        );
        assert.equal(
          registry.source.archiveInventory.glbModels.includes(
            path.posix.basename(asset.path, ".glb"),
          ),
          true,
        );

        const gltf = readGlbJson(bytes);
        assert.equal(gltf.asset.generator, "UnityGLTF");
        assert.equal(gltf.animations, undefined, `${asset.path} has animation`);
        assert.equal(gltf.skins, undefined, `${asset.path} has skin data`);
        assert.equal(gltf.cameras, undefined, `${asset.path} has cameras`);
        assert.equal(gltf.meshes.length, 1);
        assert.equal(gltf.meshes[0].primitives.length, 1);
        const positionAccessor =
          gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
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

    const textureBytes = fs.readFileSync(path.join(root, texture.path));
    assert.equal(texture.bounds, null);
    assert.deepEqual(readPngDimensions(textureBytes), texture.pixelDimensions);
    assert.deepEqual(
      listFiles(root),
      [
        "LICENSE.txt",
        "asset-registry.json",
        ...registry.assets.map((asset) => asset.path),
      ].sort(),
    );
  }
});

test("selected Kenney expansion GLBs pass the Khronos validator", async () => {
  const { validateBytes } = await import("gltf-validator");

  for (const kitCase of KIT_CASES) {
    const { root, registry } = loadKit(kitCase);
    const modelAssets = registry.assets.filter(
      (asset) => asset.mediaType === "model/gltf-binary",
    );

    for (const asset of modelAssets) {
      const bytes = fs.readFileSync(path.join(root, asset.path));
      const report = await validateBytes(new Uint8Array(bytes), {
        uri: asset.path,
        externalResourceFunction: async (uri) => {
          assert.equal(uri, "Textures/colormap.png");
          return new Uint8Array(
            fs.readFileSync(path.join(root, "models", uri)),
          );
        },
      });

      assert.equal(report.issues.numErrors, 0, asset.path);
      assert.equal(report.issues.numWarnings, 0, asset.path);
      assert.equal(report.issues.numHints, 0, asset.path);
    }
  }
});
