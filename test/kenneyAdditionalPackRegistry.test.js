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
const KEBAB_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PACKS = Object.freeze([
  Object.freeze({
    directory: "city-kit-suburban",
    name: "City Kit (Suburban)",
    pageVersion: "2.0",
    pageFileCount: 40,
    archiveGlbCount: 40,
    archiveVersion: "2.0",
    archiveBytes: 3_038_740,
    archiveSha256:
      "5869c35cf30b1c87bdb2d197b6d325eebadd2ef08ea27f04797e8e08d77a9a39",
    modelCount: 6,
    textureCount: 1,
  }),
  Object.freeze({
    directory: "city-kit-roads",
    name: "City Kit (Roads)",
    pageVersion: "2.0",
    pageFileCount: 70,
    archiveGlbCount: 72,
    archiveVersion: "2.0",
    archiveBytes: 1_716_227,
    archiveSha256:
      "2c1644a293a85d98837ef788b0cbc4b9d53dffb1280fbe9a4f927b644aaba4b0",
    modelCount: 8,
    textureCount: 1,
  }),
  Object.freeze({
    directory: "car-kit",
    name: "Car Kit",
    pageVersion: "3.1",
    pageFileCount: 45,
    archiveGlbCount: 50,
    archiveVersion: "3.1",
    archiveBytes: 4_814_237,
    archiveSha256:
      "fac7dacac5c7874348cf19729af3ef205f3d366493edaf0a827d93f4fdf3d0c4",
    modelCount: 25,
    textureCount: 1,
  }),
  Object.freeze({
    directory: "modular-buildings",
    name: "Modular Buildings",
    pageVersion: "2.1",
    pageFileCount: 100,
    archiveGlbCount: 108,
    archiveVersion: "2.1",
    archiveBytes: 1_825_490,
    archiveSha256:
      "47e1614686b4c0fe55190e88b22ff2b8b10935edf61f37f478a9b6a99477edc6",
    modelCount: 7,
    textureCount: 1,
  }),
  Object.freeze({
    directory: "retro-urban-kit",
    name: "Retro Urban Kit",
    pageVersion: "2.0",
    pageFileCount: 120,
    archiveGlbCount: 124,
    archiveVersion: "2.0",
    archiveBytes: 2_161_463,
    archiveSha256:
      "19201cbcb0d90080dfc33b54f5b4be2089de927c2a23274180798e7166d6b6ca",
    modelCount: 14,
    textureCount: 11,
  }),
  Object.freeze({
    directory: "nature-kit",
    name: "Nature Kit",
    pageVersion: "1.0",
    pageFileCount: 330,
    archiveGlbCount: 329,
    archiveVersion: "2.1",
    archiveBytes: 10_537_521,
    archiveSha256:
      "fa7974a0d342bfe63c38664ba9f8ec1a4aab8ea25f099bdc56870e33588c4d9d",
    modelCount: 10,
    textureCount: 0,
  }),
  Object.freeze({
    directory: "skyboxes",
    name: "Skyboxes",
    pageVersion: "1.0",
    pageFileCount: 5,
    archiveGlbCount: 0,
    archiveVersion: "1.0",
    archiveBytes: 4_972_122,
    archiveSha256:
      "ff339713105fe1b777ecafa0b66094e8fb1431cfcf88df761b9ad015aadf4028",
    modelCount: 0,
    textureCount: 1,
    expectedWarningsPerModel: 0,
  }),
  Object.freeze({
    directory: "cube-pets",
    name: "Cube Pets",
    pageVersion: "2.0",
    pageFileCount: 24,
    archiveGlbCount: 24,
    archiveVersion: "2.0",
    archiveBytes: 2_812_444,
    archiveSha256:
      "b3bdc99a2ec92c687b875718c5d01e9231d2711ed0e2845f295b474bb42a1283",
    modelCount: 2,
    textureCount: 1,
    expectedWarningsPerModel: 0,
    animated: true,
    skinned: false,
  }),
  Object.freeze({
    directory: "mini-characters",
    name: "Mini Characters",
    pageVersion: "1.0",
    pageFileCount: 25,
    archiveGlbCount: 26,
    archiveVersion: "1.0",
    archiveBytes: 2_403_059,
    archiveSha256:
      "9e1d48e6d7b8479ebbe84df71eb5bd8e1b3f0da546dea641890dccc8a02d0999",
    modelCount: 2,
    textureCount: 1,
    expectedWarningsPerModel: 2,
    animated: true,
    skinned: true,
  }),
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readRegistry(directory) {
  const root = path.join(VENDOR_ROOT, directory);
  return {
    root,
    registry: JSON.parse(
      fs.readFileSync(path.join(root, "asset-registry.json"), "utf8"),
    ),
  };
}

function listFiles(root, relative = "") {
  return fs
    .readdirSync(path.join(root, relative), { withFileTypes: true })
    .flatMap((entry) => {
      const child = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) return listFiles(root, child);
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

function identityMatrix() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function multiplyMatrices(left, right) {
  const result = Array(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      for (let inner = 0; inner < 4; inner += 1) {
        result[column * 4 + row] +=
          left[inner * 4 + row] * right[column * 4 + inner];
      }
    }
  }
  return result;
}

function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const [scaleX, scaleY, scaleZ] = node.scale || [1, 1, 1];
  const [translationX, translationY, translationZ] = node.translation || [
    0, 0, 0,
  ];
  return [
    (1 - 2 * y * y - 2 * z * z) * scaleX,
    (2 * x * y + 2 * w * z) * scaleX,
    (2 * x * z - 2 * w * y) * scaleX,
    0,
    (2 * x * y - 2 * w * z) * scaleY,
    (1 - 2 * x * x - 2 * z * z) * scaleY,
    (2 * y * z + 2 * w * x) * scaleY,
    0,
    (2 * x * z + 2 * w * y) * scaleZ,
    (2 * y * z - 2 * w * x) * scaleZ,
    (1 - 2 * x * x - 2 * y * y) * scaleZ,
    0,
    translationX,
    translationY,
    translationZ,
    1,
  ];
}

function transformPoint(matrix, [x, y, z]) {
  return [
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  ];
}

function accessorCorners({ min, max }) {
  return [min[0], max[0]].flatMap((x) =>
    [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z) => [x, y, z])),
  );
}

function sceneBounds(gltf) {
  const points = [];
  const visit = (nodeIndex, parentMatrix) => {
    const node = gltf.nodes[nodeIndex];
    const worldMatrix = multiplyMatrices(parentMatrix, nodeMatrix(node));
    if (node.mesh !== undefined) {
      for (const primitive of gltf.meshes[node.mesh].primitives) {
        const accessor = gltf.accessors[primitive.attributes.POSITION];
        assert.equal(Array.isArray(accessor.min), true);
        assert.equal(Array.isArray(accessor.max), true);
        points.push(
          ...accessorCorners(accessor).map((point) =>
            transformPoint(worldMatrix, point),
          ),
        );
      }
    }
    for (const child of node.children || []) visit(child, worldMatrix);
  };
  const scene = gltf.scenes[gltf.scene || 0];
  for (const nodeIndex of scene.nodes) visit(nodeIndex, identityMatrix());
  assert.ok(points.length > 0);
  return {
    min: [0, 1, 2].map((axis) =>
      Math.min(...points.map((point) => point[axis])),
    ),
    max: [0, 1, 2].map((axis) =>
      Math.max(...points.map((point) => point[axis])),
    ),
  };
}

function assertBoundsClose(actual, expected, label) {
  for (const edge of ["min", "max"]) {
    assert.equal(actual[edge].length, 3, label);
    assert.equal(expected[edge].length, 3, label);
    for (let axis = 0; axis < 3; axis += 1) {
      assert.ok(
        Math.abs(actual[edge][axis] - expected[edge][axis]) <= 1e-9,
        `${label} ${edge}[${axis}] differs: ${actual[edge][axis]} !== ${expected[edge][axis]}`,
      );
    }
  }
}

function readPngDimensions(bytes) {
  assert.deepEqual(
    bytes.subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  assert.equal(bytes.toString("ascii", 12, 16), "IHDR");
  const colorTypes = new Map([
    [0, "grayscale"],
    [2, "rgb"],
    [3, "indexed"],
    [4, "grayscale-alpha"],
    [6, "rgba"],
  ]);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes[24],
    colorType: colorTypes.get(bytes[25]) || `png-color-type-${bytes[25]}`,
  };
}

function restoreNatureArchiveSceneRoot(bytes) {
  const restored = Buffer.from(bytes);
  const normalizedMarker = Buffer.from('"scenes":[{"nodes":[0]}]');
  const markerIndex = restored.indexOf(normalizedMarker);
  assert.ok(markerIndex >= 0, "normalized Nature scene root is missing");
  assert.equal(restored.indexOf(normalizedMarker, markerIndex + 1), -1);
  const rootIndex = markerIndex + normalizedMarker.indexOf("0");
  restored[rootIndex] = "1".charCodeAt(0);
  return restored;
}

test("the additional Kenney packs pin exact official page, archive, and CC0 evidence", () => {
  for (const expected of PACKS) {
    const { root, registry } = readRegistry(expected.directory);
    assert.equal(registry.schemaVersion, 1);
    assert.equal(registry.kit.creator, "Kenney");
    assert.equal(registry.kit.name, expected.name);
    assert.equal(registry.kit.pageDeclaredVersion, expected.pageVersion);
    assert.equal(registry.kit.pageDeclaredFileCount, expected.pageFileCount);
    assert.match(
      registry.kit.officialPageUrl,
      /^https:\/\/(?:www\.)?kenney\.nl\/assets\//,
    );
    assert.match(
      registry.source.archiveUrl,
      /^https:\/\/(?:www\.)?kenney\.nl\/media\/pages\/assets\//,
    );
    assert.equal(registry.source.archiveBytes, expected.archiveBytes);
    assert.equal(registry.source.archiveSha256, expected.archiveSha256);
    assert.equal(registry.source.archiveGlbCount, expected.archiveGlbCount);
    assert.equal(
      registry.source.archiveLicenseDeclaredVersion,
      expected.archiveVersion,
    );
    assert.equal(registry.source.archiveIntegrity, "pass");
    assert.equal(registry.source.acquiredOn, "2026-08-04");
    assert.equal(registry.rights.licenseId, "CC0-1.0");
    assert.equal(registry.rights.attributionRequired, false);
    assert.deepEqual(registry.rights.permissions, {
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
    });

    for (const evidence of [registry.rights.evidence, registry.documentation]) {
      assert.match(evidence.sha256, SHA256_PATTERN);
      const bytes = fs.readFileSync(path.join(root, evidence.path));
      assert.equal(bytes.byteLength, evidence.bytes, evidence.path);
      assert.equal(sha256(bytes), evidence.sha256, evidence.path);
    }
    assert.equal(
      fs
        .readFileSync(path.join(root, registry.rights.evidence.path), "utf8")
        .includes(registry.rights.evidence.statement),
      true,
    );

    const models = registry.assets.filter(
      ({ mediaType }) => mediaType === "model/gltf-binary",
    );
    const textures = registry.assets.filter(
      ({ mediaType }) => mediaType === "image/png",
    );
    assert.equal(models.length, expected.modelCount, expected.directory);
    assert.equal(textures.length, expected.textureCount, expected.directory);
    assert.equal(registry.usage.geographicTruth, false);
    assert.equal(registry.usage.collision, "none");
    assert.deepEqual(registry.usage.authoritativeFor, []);
  }

  const nature = readRegistry("nature-kit").registry;
  assert.equal(nature.source.pageArchiveVersionComparison, "mismatch-recorded");
  assert.notEqual(
    nature.kit.pageDeclaredVersion,
    nature.source.archiveLicenseDeclaredVersion,
  );
  assert.deepEqual(nature.source.normalization, {
    recipeId: "kenney-scene-root-normalization-v1",
    change:
      "Set scene 0 root nodes from [1] to [0] so the referenced node is not simultaneously a child.",
    geometryMutation: false,
    materialMutation: false,
    fileLengthMutation: false,
  });
});

test("every additional Kenney asset matches its registry, GLB bounds, and local dependencies", () => {
  for (const expected of PACKS) {
    const { root, registry } = readRegistry(expected.directory);
    const ids = new Set();
    const paths = new Set();
    const assetsByPath = new Map(
      registry.assets.map((asset) => [asset.path, asset]),
    );

    for (const asset of registry.assets) {
      assert.equal(ids.has(asset.id), false, `duplicate id ${asset.id}`);
      assert.equal(
        paths.has(asset.path),
        false,
        `duplicate path ${asset.path}`,
      );
      ids.add(asset.id);
      paths.add(asset.path);
      assert.match(asset.id, KEBAB_ID_PATTERN);
      assert.equal(path.posix.normalize(asset.path), asset.path);
      assert.equal(path.posix.isAbsolute(asset.path), false);
      assert.equal(asset.path.startsWith("../"), false);
      assert.match(asset.sha256, SHA256_PATTERN);
      assert.equal(asset.geographicTruth, false);
      assert.equal(asset.collision, "none");
      assert.equal(typeof asset.semanticCategory, "string");
      assert.ok(asset.semanticCategory.length > 0);

      const bytes = fs.readFileSync(path.join(root, asset.path));
      assert.equal(bytes.byteLength, asset.bytes, asset.path);
      assert.equal(sha256(bytes), asset.sha256, asset.path);

      if (asset.mediaType === "image/png") {
        assert.deepEqual(readPngDimensions(bytes), asset.pixelDimensions);
        assert.equal(asset.bounds, null);
        assert.deepEqual(asset.dependencies, []);
        continue;
      }

      assert.equal(asset.mediaType, "model/gltf-binary");
      const gltf = readGlbJson(bytes);
      assert.equal(gltf.asset.version, "2.0");
      assert.equal(
        Array.isArray(gltf.animations),
        expected.animated === true,
        `${asset.path} animation contract differs`,
      );
      assert.equal(
        Array.isArray(gltf.skins),
        expected.skinned === true,
        `${asset.path} skin contract differs`,
      );
      assert.equal(gltf.cameras, undefined, `${asset.path} has cameras`);
      assert.equal(
        (gltf.buffers || []).every(({ uri }) => uri === undefined),
        true,
        `${asset.path} has an external buffer`,
      );
      assertBoundsClose(sceneBounds(gltf), asset.bounds, asset.path);

      const dependencyIds = (gltf.images || []).map(({ uri }) => {
        assert.equal(typeof uri, "string", `${asset.path} embeds an image`);
        assert.equal(
          uri.includes(":"),
          false,
          `${asset.path} has remote image`,
        );
        assert.equal(
          uri.includes("\\"),
          false,
          `${asset.path} has unsafe image`,
        );
        assert.equal(path.posix.isAbsolute(uri), false);
        assert.equal(path.posix.normalize(uri), uri);
        assert.equal(uri.startsWith("../"), false);
        const dependencyPath = path.posix.join(
          path.posix.dirname(asset.path),
          uri,
        );
        const dependency = assetsByPath.get(dependencyPath);
        assert.ok(
          dependency,
          `${asset.path} has unregistered ${dependencyPath}`,
        );
        assert.equal(dependency.mediaType, "image/png");
        return dependency.id;
      });
      assert.deepEqual(asset.dependencies, dependencyIds, asset.path);
      for (const dependencyId of asset.dependencies) {
        assert.match(dependencyId, KEBAB_ID_PATTERN);
      }
    }

    const expectedFiles = [
      "LICENSE.txt",
      "UPSTREAM_README.md",
      "asset-registry.json",
      ...registry.assets.map(({ path: assetPath }) => assetPath),
    ].sort();
    assert.deepEqual(listFiles(root), expectedFiles, expected.directory);
  }
});

test("the admitted subsets stay small, purposeful, and non-authoritative", () => {
  const allRegistries = PACKS.map(
    ({ directory }) => readRegistry(directory).registry,
  );
  const allAssets = allRegistries.flatMap(({ assets }) => assets);
  const allModels = allAssets.filter(
    ({ mediaType }) => mediaType === "model/gltf-binary",
  );
  assert.equal(allModels.length, 74);
  assert.equal(allAssets.length, 92);
  const registeredBytes = allAssets.reduce(
    (total, { bytes }) => total + bytes,
    0,
  );
  assert.equal(registeredBytes, 8_318_729);
  assert.ok(registeredBytes < 8_500_000);

  const roads = readRegistry("city-kit-roads").registry;
  assert.equal(
    roads.assets
      .filter(({ mediaType }) => mediaType === "model/gltf-binary")
      .every(({ kind }) =>
        ["road-grid-template", "street-furniture-template"].includes(kind),
      ),
    true,
  );

  const nature = readRegistry("nature-kit").registry;
  assert.deepEqual(
    nature.assets.map(({ id, semanticCategory, dependencies, bounds }) => ({
      id,
      semanticCategory,
      dependencies,
      bounds,
    })),
    [
      {
        id: "platform-beach",
        semanticCategory: "source-bound-beach-platform-accent",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.445000023, -0.05, -0.3539196],
          max: [0.4481971, 0.0324999958, 0.369999975],
        },
      },
      {
        id: "rock-large-a",
        semanticCategory: "source-bound-coastal-rock-accent-a",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.392453343, -0.050000000000000294, -0.5077307],
          max: [0.392453343, 0.20977596600000004, 0.5077307],
        },
      },
      {
        id: "rock-large-b",
        semanticCategory: "source-bound-coastal-rock-accent-b",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.383357555, -0.05000000000000059, -0.5077307],
          max: [0.383357555, 0.38025400000000004, 0.5077307],
        },
      },
      {
        id: "cliff-block-slope-rock",
        semanticCategory: "presentation-only-mountain-cliff-slope",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.599999964, -0.050000005021570273, -0.5],
          max: [0.6, 0.95, 0.5],
        },
      },
      {
        id: "cliff-large-rock",
        semanticCategory: "presentation-only-mountain-cliff-large",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.5, -0.05, 0.0814999938],
          max: [0.5, 0.95, 0.5],
        },
      },
      {
        id: "cliff-top-rock",
        semanticCategory: "presentation-only-mountain-cliff-top",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.5, -0.05000000000000018, 0.231499985],
          max: [0.5, 0.95, 0.5],
        },
      },
      {
        id: "rock-tall-a",
        semanticCategory: "presentation-only-mountain-rock-tall-a",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.491534442, -0.05, -0.3416054],
          max: [0.491534442, 0.9459259, 0.3416054],
        },
      },
      {
        id: "rock-tall-b",
        semanticCategory: "presentation-only-mountain-rock-tall-b",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.382394224, -0.050000000000000544, -0.3850187],
          max: [0.382394224, 0.8337796, 0.3850187],
        },
      },
      {
        id: "tree-palm-short",
        semanticCategory: "coastal-palm-short",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.5171644, -0.05, -0.514597654],
          max: [0.517164767, 1.00623186, 0.5197315],
        },
      },
      {
        id: "tree-palm-tall",
        semanticCategory: "coastal-palm-tall",
        dependencies: [],
        bounds: {
          coordinateSpace: "model-local",
          units: "upstream-model-unit",
          min: [-0.5171644, -0.05, -0.514597654],
          max: [0.517164767, 1.305659, 0.5197315],
        },
      },
    ],
  );

  const natureRoot = path.join(VENDOR_ROOT, "nature-kit");
  for (const asset of nature.assets) {
    assert.match(asset.sourceSha256, SHA256_PATTERN);
    assert.notEqual(asset.sourceSha256, asset.sha256);
    assert.equal(asset.sourceBytes, asset.bytes);
    assert.equal(
      asset.normalizationRecipeId,
      nature.source.normalization.recipeId,
    );
    assert.equal(
      asset.sourceArchivePath,
      `Models/GLTF format/${path.posix.basename(asset.path)}`,
    );
    const runtimeBytes = fs.readFileSync(path.join(natureRoot, asset.path));
    assert.equal(
      sha256(restoreNatureArchiveSceneRoot(runtimeBytes)),
      asset.sourceSha256,
    );
    assert.deepEqual(readGlbJson(runtimeBytes).scenes[0].nodes, [0]);
  }
});

test("all additional Kenney runtime GLBs pass Khronos validation", async () => {
  const { validateBytes } = await import("gltf-validator");

  for (const { directory, expectedWarningsPerModel = 0 } of PACKS) {
    const { root, registry } = readRegistry(directory);
    for (const asset of registry.assets.filter(
      ({ mediaType }) => mediaType === "model/gltf-binary",
    )) {
      const bytes = fs.readFileSync(path.join(root, asset.path));
      const report = await validateBytes(new Uint8Array(bytes), {
        uri: asset.path,
        externalResourceFunction: async (uri) =>
          new Uint8Array(
            fs.readFileSync(
              path.join(root, path.posix.dirname(asset.path), uri),
            ),
          ),
      });
      assert.equal(report.issues.numErrors, 0, asset.path);
      assert.equal(
        report.issues.numWarnings,
        expectedWarningsPerModel,
        asset.path,
      );
      assert.equal(report.issues.numHints, 0, asset.path);
    }
  }
});
