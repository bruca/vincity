import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";

const SHELL_URLS_MARKER = '"__VINCITY_SHELL_URLS__"';
const SHELL_VERSION_MARKER = '"__VINCITY_SHELL_VERSION__"';
const BASE_WORLD_PUBLIC_DIRECTORY = "data/generated/client/public";
const DEVELOPMENT_WORLD_PUBLIC_DIRECTORY = "data/generated/development/public";
const CURATOR_WORLD_PUBLIC_DIRECTORY = "data/generated/curator-preview/public";

export function worldPublicDirectoryForMode(mode) {
  if (mode === "development-preview") return DEVELOPMENT_WORLD_PUBLIC_DIRECTORY;
  if (mode === "curator-review") return CURATOR_WORLD_PUBLIC_DIRECTORY;
  return BASE_WORLD_PUBLIC_DIRECTORY;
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

export function collectOfflineShellUrls(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Vite did not emit a valid client asset manifest.");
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
  return [...paths].sort();
}

function replaceExactlyOnce(source, marker, replacement) {
  const pieces = source.split(marker);
  if (pieces.length !== 2) {
    throw new Error(`Service-worker build marker ${marker} is missing.`);
  }
  return `${pieces[0]}${replacement}${pieces[1]}`;
}

export function createOfflineShellPlugin() {
  let resolvedConfig;
  let builtOutputDirectory;
  return {
    name: "vincity-offline-shell",
    apply: "build",
    configResolved(config) {
      resolvedConfig = config;
    },
    async writeBundle(outputOptions, bundle) {
      const manifestAsset = bundle["asset-manifest.json"];
      const indexAsset = bundle["index.html"];
      if (manifestAsset?.type !== "asset" || indexAsset?.type !== "asset") {
        throw new Error(
          "Vincity requires Vite's asset manifest and index entry to build its offline shell.",
        );
      }
      const manifestSource = manifestAsset.source.toString();
      const manifest = JSON.parse(manifestSource);
      const shellUrls = collectOfflineShellUrls(manifest);
      const root = resolvedConfig.root;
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
    build: {
      emptyOutDir: true,
      license: { fileName: "THIRD_PARTY_SOFTWARE_LICENSES.md" },
      manifest: "asset-manifest.json",
      outDir: ".build/client",
      sourcemap: true,
    },
    server: {
      host: "127.0.0.1",
      port: Number(env.VINCITY_WEB_PORT || 3000),
      proxy: {
        "/api": `http://127.0.0.1:${apiPort}`,
      },
    },
  };
});
