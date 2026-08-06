import { createHash } from "node:crypto";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import { validateStaticClientOutput } from "./scripts/validate-static-client.mjs";

const SHELL_URLS_MARKER = '"__VINCITY_SHELL_URLS__"';
const SHELL_VERSION_MARKER = '"__VINCITY_SHELL_VERSION__"';
const BASE_WORLD_PUBLIC_DIRECTORY = "data/generated/client/public";
const DEVELOPMENT_WORLD_PUBLIC_DIRECTORY = "data/generated/development/public";
const CURATOR_WORLD_PUBLIC_DIRECTORY = "data/generated/curator-preview/public";
const KENNEY_VENDOR_SOURCE_DIRECTORY = "src/client/public/vendor/kenney";
const KENNEY_VENDOR_PUBLIC_PATH = "vendor/kenney";
const MAX_KENNEY_PACK_COUNT = 16;
const MAX_KENNEY_FILES_PER_PACK = 256;
const MAX_KENNEY_OFFLINE_FILE_COUNT = 1_024;
const MAX_KENNEY_OFFLINE_BYTES = 16 * 1024 * 1024;
const MAX_KENNEY_REGISTRY_BYTES = 512 * 1024;
const MAX_KENNEY_FILE_BYTES = 8 * 1024 * 1024;
export const CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES = 440_000;
export const MAX_CLIENT_JAVASCRIPT_CHUNK_BYTES = 500_000;
export const BABYLON_DEVELOPMENT_ENTRYPOINTS = Object.freeze([
  "@babylonjs/core/Cameras/arcRotateCamera.js",
  "@babylonjs/core/Cameras/universalCamera.js",
  "@babylonjs/core/Culling/ray.js",
  "@babylonjs/core/Engines/engine.js",
  "@babylonjs/core/Layers/layer.js",
  "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator.js",
  "@babylonjs/core/Lights/Shadows/shadowGenerator.js",
  "@babylonjs/core/Lights/directionalLight.js",
  "@babylonjs/core/Lights/hemisphericLight.js",
  "@babylonjs/core/Loading/sceneLoader.js",
  "@babylonjs/core/Loading/sceneLoaderFlags.js",
  "@babylonjs/core/Materials/Textures/texture.js",
  "@babylonjs/core/Materials/standardMaterial.js",
  "@babylonjs/core/Maths/math.color.js",
  "@babylonjs/core/Maths/math.vector.js",
  "@babylonjs/core/Meshes/meshBuilder.js",
  "@babylonjs/core/Meshes/polygonMesh.js",
  "@babylonjs/core/Meshes/transformNode.js",
  "@babylonjs/core/scene.js",
  "@babylonjs/loaders/glTF/index.js",
]);

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function worldPublicDirectoryForMode(mode) {
  if (mode === "development-preview") return DEVELOPMENT_WORLD_PUBLIC_DIRECTORY;
  if (mode === "curator-review") return CURATOR_WORLD_PUBLIC_DIRECTORY;
  return BASE_WORLD_PUBLIC_DIRECTORY;
}

function assertSafeRelativePath(value, label) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 256 ||
    value.startsWith("/") ||
    value.includes("\\") ||
    value.includes("%") ||
    value.includes("?") ||
    value.includes("#") ||
    /^[a-z][a-z0-9+.-]*:/i.test(value) ||
    !/^[A-Za-z0-9._/-]+$/.test(value)
  ) {
    throw new Error(`Unsafe ${label} path: ${value}`);
  }
  const segments = value.split("/");
  if (
    segments.some(
      (segment) => segment.length === 0 || segment === "." || segment === "..",
    ) ||
    path.posix.normalize(value) !== value
  ) {
    throw new Error(`Unsafe ${label} path: ${value}`);
  }
  return value;
}

function addManifestPath(paths, value) {
  if (typeof value !== "string") return;
  if (
    value.length === 0 ||
    value.startsWith("/") ||
    value.includes("..") ||
    /^[a-z][a-z0-9+.-]*:/i.test(value)
  ) {
    throw new Error(`Unsafe Vite shell asset path: ${value}`);
  }
  paths.add(`./${value}`);
}

export function collectOfflineShellUrls(manifest, additionalPaths = []) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Vite did not emit a valid client asset manifest.");
  }
  if (!Array.isArray(additionalPaths)) {
    throw new Error("Additional Vite shell asset paths must be an array.");
  }
  const paths = new Set([
    "./",
    "./THIRD_PARTY_SOFTWARE_LICENSES.md",
    "./THIRD_PARTY_SOFTWARE_NOTICES.md",
    "./index.html",
    "./manifest.webmanifest",
    "./asset-manifest.json",
  ]);
  for (const entry of Object.values(manifest)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    addManifestPath(paths, entry.file);
    for (const css of entry.css || []) addManifestPath(paths, css);
    for (const asset of entry.assets || []) addManifestPath(paths, asset);
  }
  for (const additionalPath of additionalPaths) {
    addManifestPath(paths, additionalPath);
  }
  return [...paths].sort();
}

export function findOversizedJavaScriptChunks(
  bundle,
  maximumBytes = MAX_CLIENT_JAVASCRIPT_CHUNK_BYTES,
) {
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
    throw new TypeError("The emitted client bundle is invalid.");
  }
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    throw new TypeError("The JavaScript chunk limit is invalid.");
  }
  return Object.values(bundle)
    .filter(
      (entry) =>
        entry?.type === "chunk" &&
        typeof entry.fileName === "string" &&
        typeof entry.code === "string" &&
        Buffer.byteLength(entry.code) > maximumBytes,
    )
    .map((entry) =>
      Object.freeze({
        fileName: entry.fileName,
        bytes: Buffer.byteLength(entry.code),
      }),
    )
    .sort((left, right) => left.fileName.localeCompare(right.fileName));
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertDigestDescriptor(descriptor, label) {
  if (
    !descriptor ||
    !Number.isSafeInteger(descriptor.bytes) ||
    descriptor.bytes <= 0 ||
    descriptor.bytes > MAX_KENNEY_FILE_BYTES ||
    typeof descriptor.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(descriptor.sha256)
  ) {
    throw new Error(
      `${label} must declare bounded bytes and a SHA-256 digest.`,
    );
  }
}

async function readPlainRegisteredFile(root, relativePath, descriptor, label) {
  const safePath = assertSafeRelativePath(relativePath, label);
  let cursor = root;
  const segments = safePath.split("/");
  for (const segment of segments.slice(0, -1)) {
    cursor = path.join(cursor, segment);
    const information = await lstat(cursor);
    if (!information.isDirectory() || information.isSymbolicLink()) {
      throw new Error(`${label} must stay inside plain directories.`);
    }
  }
  const filename = path.join(cursor, segments.at(-1));
  const information = await lstat(filename);
  if (!information.isFile() || information.isSymbolicLink()) {
    throw new Error(`${label} must be a plain file.`);
  }
  if (information.size > MAX_KENNEY_FILE_BYTES) {
    throw new Error(`${label} exceeds the offline-shell per-file limit.`);
  }
  const bytes = await readFile(filename);
  const digest = sha256(bytes);
  if (
    descriptor &&
    (bytes.length !== descriptor.bytes || digest !== descriptor.sha256)
  ) {
    throw new Error(`${label} failed its registered integrity check.`);
  }
  return Object.freeze({ bytes: bytes.length, sha256: digest });
}

function declaredSupportFiles(registry) {
  const descriptors = [];
  const rights = registry.rights;
  if (rights && typeof rights === "object" && !Array.isArray(rights)) {
    const rightsSections = [rights, ...Object.values(rights)];
    for (const section of rightsSections) {
      if (!section || typeof section !== "object" || Array.isArray(section)) {
        continue;
      }
      if (section.evidence?.path !== undefined) {
        descriptors.push({
          path: section.evidence.path,
          bytes: section.evidence.bytes,
          sha256: section.evidence.sha256,
          label: "licence evidence",
        });
      }
      if (section.licenseTextPath !== undefined) {
        descriptors.push({
          path: section.licenseTextPath,
          bytes: section.licenseTextBytes,
          sha256: section.licenseTextSha256,
          label: "licence text",
        });
      }
    }
  }
  if (registry.documentation?.path !== undefined) {
    descriptors.push({
      path: registry.documentation.path,
      bytes: registry.documentation.bytes,
      sha256: registry.documentation.sha256,
      label: "source evidence",
    });
  }
  return descriptors;
}

/**
 * Discover every directly registered Kenney pack and return the bounded,
 * integrity-checked public files that must accompany the application shell.
 *
 * @param {string} vendorRoot
 */
export async function collectKenneyOfflineShellEntries(
  vendorRoot = path.resolve(process.cwd(), KENNEY_VENDOR_SOURCE_DIRECTORY),
) {
  const rootInformation = await lstat(vendorRoot);
  if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
    throw new Error("The Kenney vendor root must be a plain directory.");
  }
  const vendorEntries = await readdir(vendorRoot, { withFileTypes: true });
  if (vendorEntries.some((entry) => entry.isSymbolicLink())) {
    throw new Error("The Kenney vendor root must not contain symbolic links.");
  }
  const packEntries = vendorEntries
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
    .sort((left, right) => compareText(left.name, right.name));
  if (packEntries.length > MAX_KENNEY_PACK_COUNT) {
    throw new Error(
      "The Kenney offline shell exceeds its registered-pack limit.",
    );
  }

  const registeredIds = new Set();
  const files = new Map();
  let totalBytes = 0;

  async function addFile(packName, packRoot, relativePath, descriptor, label) {
    assertDigestDescriptor(descriptor, label);
    const safePath = assertSafeRelativePath(relativePath, label);
    const publicPath = `${KENNEY_VENDOR_PUBLIC_PATH}/${packName}/${safePath}`;
    const existing = files.get(publicPath);
    if (existing) {
      if (
        existing.bytes !== descriptor.bytes ||
        existing.sha256 !== descriptor.sha256
      ) {
        throw new Error(`${label} has conflicting integrity declarations.`);
      }
      return;
    }
    const integrity = await readPlainRegisteredFile(
      packRoot,
      safePath,
      descriptor,
      label,
    );
    totalBytes += integrity.bytes;
    if (
      files.size + 1 > MAX_KENNEY_OFFLINE_FILE_COUNT ||
      totalBytes > MAX_KENNEY_OFFLINE_BYTES
    ) {
      throw new Error(
        "The Kenney offline shell exceeds its file or byte limit.",
      );
    }
    files.set(publicPath, Object.freeze({ path: publicPath, ...integrity }));
  }

  for (const packEntry of packEntries) {
    const packName = assertSafeRelativePath(packEntry.name, "Kenney pack");
    if (packName.includes("/")) {
      throw new Error(`Unsafe Kenney pack path: ${packName}`);
    }
    const packRoot = path.join(vendorRoot, packName);
    const registryIntegrity = await readPlainRegisteredFile(
      packRoot,
      "asset-registry.json",
      null,
      `${packName} asset registry`,
    );
    if (registryIntegrity.bytes > MAX_KENNEY_REGISTRY_BYTES) {
      throw new Error(`${packName} asset registry exceeds its byte limit.`);
    }
    const registryBytes = await readFile(
      path.join(packRoot, "asset-registry.json"),
    );
    let registry;
    try {
      registry = JSON.parse(registryBytes.toString("utf8"));
    } catch {
      throw new Error(`${packName} asset registry is not valid JSON.`);
    }
    if (
      !registry ||
      typeof registry !== "object" ||
      Array.isArray(registry) ||
      registry.schemaVersion !== 1 ||
      typeof registry.registryId !== "string" ||
      registry.registryId.length === 0 ||
      registeredIds.has(registry.registryId) ||
      !Array.isArray(registry.assets) ||
      registry.assets.length > MAX_KENNEY_FILES_PER_PACK
    ) {
      throw new Error(
        `${packName} asset registry is invalid or exceeds limits.`,
      );
    }
    registeredIds.add(registry.registryId);

    totalBytes += registryIntegrity.bytes;
    if (
      files.size + 1 > MAX_KENNEY_OFFLINE_FILE_COUNT ||
      totalBytes > MAX_KENNEY_OFFLINE_BYTES
    ) {
      throw new Error(
        "The Kenney offline shell exceeds its file or byte limit.",
      );
    }
    const registryPublicPath = `${KENNEY_VENDOR_PUBLIC_PATH}/${packName}/asset-registry.json`;
    files.set(
      registryPublicPath,
      Object.freeze({ path: registryPublicPath, ...registryIntegrity }),
    );

    for (const asset of registry.assets) {
      await addFile(
        packName,
        packRoot,
        asset?.path,
        asset,
        `${packName} registered asset`,
      );
    }
    for (const supportFile of declaredSupportFiles(registry)) {
      await addFile(
        packName,
        packRoot,
        supportFile.path,
        supportFile,
        `${packName} ${supportFile.label}`,
      );
    }
  }

  const sortedFiles = [...files.values()].sort((left, right) =>
    compareText(left.path, right.path),
  );
  const fingerprint = sha256(
    Buffer.from(
      JSON.stringify(
        sortedFiles.map(({ path: publicPath, bytes, sha256: digest }) => [
          publicPath,
          bytes,
          digest,
        ]),
      ),
    ),
  );
  return Object.freeze({
    files: Object.freeze(sortedFiles),
    paths: Object.freeze(sortedFiles.map((file) => file.path)),
    registryCount: registeredIds.size,
    totalBytes,
    fingerprint,
  });
}

async function verifyKenneyOfflineShellOutput(outputRoot, files) {
  for (const file of files) {
    await readPlainRegisteredFile(
      outputRoot,
      file.path,
      file,
      `Emitted Kenney shell file ${file.path}`,
    );
  }
}

function replaceExactlyOnce(source, marker, replacement) {
  const pieces = source.split(marker);
  if (pieces.length !== 2) {
    throw new Error(`Service-worker build marker ${marker} is missing.`);
  }
  return `${pieces[0]}${replacement}${pieces[1]}`;
}

function deploymentRevision() {
  const revision = process.env.VINCITY_DEPLOY_REVISION || "local";
  if (revision !== "local" && !/^[a-f0-9]{40,64}$/i.test(revision)) {
    throw new Error(
      "VINCITY_DEPLOY_REVISION must be a 40-64 character hexadecimal commit identifier.",
    );
  }
  return revision.toLowerCase();
}

export function createOfflineShellPlugin() {
  let resolvedConfig;
  let builtOutputDirectory;
  let kenneyShell;
  return {
    name: "vincity-offline-shell",
    apply: "build",
    configResolved(config) {
      resolvedConfig = config;
    },
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: {
            name: "vincity-deploy-revision",
            content: deploymentRevision(),
          },
          injectTo: "head",
        },
      ];
    },
    async writeBundle(outputOptions, bundle) {
      const oversizedChunks = findOversizedJavaScriptChunks(bundle);
      if (oversizedChunks.length > 0) {
        throw new Error(
          `Vincity client JavaScript chunks exceed ${MAX_CLIENT_JAVASCRIPT_CHUNK_BYTES} bytes: ${oversizedChunks
            .map(({ fileName, bytes }) => `${fileName} (${bytes})`)
            .join(", ")}.`,
        );
      }
      const manifestAsset = bundle["asset-manifest.json"];
      const indexAsset = bundle["index.html"];
      if (manifestAsset?.type !== "asset" || indexAsset?.type !== "asset") {
        throw new Error(
          "Vincity requires Vite's asset manifest and index entry to build its offline shell.",
        );
      }
      const manifestSource = manifestAsset.source.toString();
      const manifest = JSON.parse(manifestSource);
      const root = resolvedConfig.root;
      kenneyShell = await collectKenneyOfflineShellEntries(
        path.resolve(root, KENNEY_VENDOR_SOURCE_DIRECTORY),
      );
      const shellUrls = collectOfflineShellUrls(manifest, kenneyShell.paths);
      const workerTemplate = await readFile(
        path.resolve(root, "src/client/public/sw.js"),
        "utf8",
      );
      const webManifest = await readFile(
        path.resolve(root, "src/client/public/manifest.webmanifest"),
      );
      const version = createHash("sha256")
        .update(workerTemplate)
        .update(manifestSource)
        .update(indexAsset.source)
        .update(webManifest)
        .update(JSON.stringify(shellUrls))
        .update(kenneyShell.fingerprint)
        .digest("hex")
        .slice(0, 20);
      const emittedWorker = replaceExactlyOnce(
        replaceExactlyOnce(
          workerTemplate,
          SHELL_URLS_MARKER,
          JSON.stringify(shellUrls),
        ),
        SHELL_VERSION_MARKER,
        JSON.stringify(version),
      );
      const outDir = outputOptions.dir || resolvedConfig.build.outDir;
      builtOutputDirectory = path.resolve(root, outDir);
      await writeFile(path.join(builtOutputDirectory, "sw.js"), emittedWorker);
    },
    async closeBundle() {
      if (!builtOutputDirectory) return;
      await verifyKenneyOfflineShellOutput(
        builtOutputDirectory,
        kenneyShell?.files || [],
      );
      for (const filename of [
        "THIRD_PARTY_SOFTWARE_LICENSES.md",
        "THIRD_PARTY_SOFTWARE_NOTICES.md",
      ]) {
        const contents = await readFile(
          path.join(builtOutputDirectory, filename),
          "utf8",
        );
        if (!contents.trim()) {
          throw new Error(`Vite emitted an empty software notice: ${filename}`);
        }
      }
      validateStaticClientOutput({ outputRoot: builtOutputDirectory });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VINCITY_");
  const apiPort = env.VINCITY_API_PORT || "3001";

  return {
    base: "./",
    plugins: [createOfflineShellPlugin()],
    publicDir: worldPublicDirectoryForMode(mode),
    // Babylon is dynamically imported after the shell renders. Explicitly
    // pre-bundling its actual deep entrypoints prevents a cold Vite session
    // from making the browser request and transform more than a thousand ESM
    // modules before Vincity can draw its first city frame.
    optimizeDeps: {
      include: [...BABYLON_DEVELOPMENT_ENTRYPOINTS],
    },
    build: {
      emptyOutDir: true,
      license: { fileName: "THIRD_PARTY_SOFTWARE_LICENSES.md" },
      manifest: "asset-manifest.json",
      outDir: ".build/client",
      rolldownOptions: {
        output: {
          // Babylon registers several classes through import-time side effects.
          // Preserve their source execution order when the renderer is divided
          // across bounded chunks so base classes exist before subclasses run.
          strictExecutionOrder: true,
          codeSplitting: {
            maxSize: CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES,
            groups: [
              {
                name: "babylon-core",
                test: /node_modules[\\/]@babylonjs[\\/]core[\\/]/,
                priority: 30,
                maxSize: CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES,
              },
              {
                name: "babylon-loaders",
                test: /node_modules[\\/]@babylonjs[\\/]loaders[\\/]/,
                priority: 20,
                maxSize: CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES,
              },
              {
                name: "vincity-babylon-adapters",
                test: (moduleId) =>
                  /src[\\/]client[\\/]babylon[^\\/]*\.mjs$/.test(moduleId) &&
                  !moduleId.endsWith("/babylonWorld.mjs"),
                priority: 10,
                maxSize: CLIENT_JAVASCRIPT_CHUNK_TARGET_BYTES,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
      sourcemap: true,
    },
    server: {
      host: "127.0.0.1",
      port: Number(env.VINCITY_WEB_PORT || 3000),
      strictPort: true,
      proxy: {
        "/api": `http://127.0.0.1:${apiPort}`,
      },
    },
  };
});
