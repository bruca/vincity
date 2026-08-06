#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const DEFAULT_OUTPUT_ROOT = path.join(projectRoot, ".build", "client");
const DEFAULT_SOURCE_MANIFEST = path.join(
  projectRoot,
  "src",
  "client",
  "public",
  "manifest.webmanifest",
);
const REQUIRED_OUTPUT_FILES = Object.freeze([
  "index.html",
  "manifest.webmanifest",
  "sw.js",
  "asset-manifest.json",
  "THIRD_PARTY_SOFTWARE_LICENSES.md",
  "THIRD_PARTY_SOFTWARE_NOTICES.md",
]);
const REQUIRED_SHELL_URLS = Object.freeze([
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./asset-manifest.json",
  "./THIRD_PARTY_SOFTWARE_LICENSES.md",
  "./THIRD_PARTY_SOFTWARE_NOTICES.md",
]);
const HASHED_JAVASCRIPT_PATH =
  /^\.\/assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8,}\.js$/;
const HASHED_STYLESHEET_PATH =
  /^\.\/assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8,}\.css$/;
const DEPLOYMENT_REVISION = /^(?:local|[a-f0-9]{40,64})$/;

function parseJson(source, label) {
  let value;
  try {
    value = JSON.parse(source);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must contain a JSON object.`);
  }
  return value;
}

function safeRelativeFile(reference, label) {
  if (reference === "./") return "index.html";
  if (
    typeof reference !== "string" ||
    !reference.startsWith("./") ||
    reference.length < 3 ||
    reference.length > 512 ||
    reference.includes("\\") ||
    reference.includes("%") ||
    reference.includes("?") ||
    reference.includes("#")
  ) {
    throw new Error(`${label} must be a bounded ./-relative artifact URL.`);
  }
  const relativePath = reference.slice(2);
  const segments = relativePath.split("/");
  if (
    segments.some(
      (segment) => segment.length === 0 || segment === "." || segment === "..",
    ) ||
    path.posix.normalize(relativePath) !== relativePath ||
    !/^[A-Za-z0-9._/-]+$/.test(relativePath)
  ) {
    throw new Error(`${label} escapes or is not a safe artifact path.`);
  }
  return relativePath;
}

function assertPlainFile(root, relativePath, label = relativePath) {
  const safePath = safeRelativeFile(`./${relativePath}`, label);
  let cursor = root;
  for (const segment of safePath.split("/").slice(0, -1)) {
    cursor = path.join(cursor, segment);
    if (!fs.existsSync(cursor)) {
      throw new Error(`${label} has a missing parent directory.`);
    }
    const information = fs.lstatSync(cursor);
    if (!information.isDirectory() || information.isSymbolicLink()) {
      throw new Error(`${label} must stay inside plain directories.`);
    }
  }
  const filename = path.join(root, safePath);
  if (!fs.existsSync(filename)) {
    throw new Error(`${label} is missing.`);
  }
  const information = fs.lstatSync(filename);
  if (!information.isFile() || information.isSymbolicLink()) {
    throw new Error(`${label} must be a plain file.`);
  }
  const bytes = fs.readFileSync(filename);
  if (bytes.length === 0) {
    throw new Error(`${label} must not be empty.`);
  }
  return bytes;
}

function parseTagAttributes(tag) {
  const attributes = Object.create(null);
  for (const match of tag.matchAll(
    /([A-Za-z][A-Za-z0-9:_-]*)\s*=\s*(["'])(.*?)\2/g,
  )) {
    attributes[match[1].toLowerCase()] = match[3];
  }
  return attributes;
}

/** Inspect only the script/link surface emitted by Vincity's controlled HTML. */
export function inspectBuiltIndex(indexHtml) {
  if (typeof indexHtml !== "string" || indexHtml.length === 0) {
    throw new Error("The static client index must be non-empty HTML.");
  }
  if (/\/?src\/client\/app\.mjs(?:[?"'#]|$)/i.test(indexHtml)) {
    throw new Error(
      "The static client contains the raw /src/client/app.mjs entry instead of a built asset.",
    );
  }

  const manifests = [];
  const moduleScripts = [];
  const stylesheets = [];
  const deploymentRevisions = [];
  const localLinkReferences = [];
  for (const match of indexHtml.matchAll(/<(script|link|meta)\b[^>]*>/gi)) {
    const tagName = match[1].toLowerCase();
    const attributes = parseTagAttributes(match[0]);
    if (
      tagName === "meta" &&
      attributes.name?.toLowerCase() === "vincity-deploy-revision"
    ) {
      deploymentRevisions.push(attributes.content);
    }
    if (tagName === "script" && attributes.type === "module") {
      if (!attributes.src) {
        throw new Error("The built module script must have a src URL.");
      }
      moduleScripts.push(attributes.src);
    }
    if (tagName !== "link") continue;
    const relationships = String(attributes.rel || "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (relationships.includes("manifest")) manifests.push(attributes.href);
    if (relationships.includes("stylesheet")) stylesheets.push(attributes.href);
    if (attributes.href?.startsWith("./")) {
      localLinkReferences.push(attributes.href);
    } else if (
      relationships.some((relationship) =>
        ["manifest", "stylesheet", "modulepreload"].includes(relationship),
      )
    ) {
      throw new Error(
        `The built ${relationships.join("/")} link breaks the deployment base path.`,
      );
    }
  }

  if (manifests.length !== 1 || manifests[0] !== "./manifest.webmanifest") {
    throw new Error(
      "The built index must link exactly one ./manifest.webmanifest.",
    );
  }
  if (
    moduleScripts.length !== 1 ||
    !HASHED_JAVASCRIPT_PATH.test(moduleScripts[0])
  ) {
    throw new Error(
      "The built index must load exactly one relative hashed JavaScript entry.",
    );
  }
  if (
    stylesheets.length < 1 ||
    stylesheets.some((reference) => !HASHED_STYLESHEET_PATH.test(reference))
  ) {
    throw new Error(
      "The built index must load at least one relative hashed stylesheet.",
    );
  }
  if (
    deploymentRevisions.length !== 1 ||
    !DEPLOYMENT_REVISION.test(deploymentRevisions[0] || "")
  ) {
    throw new Error(
      "The built index must identify exactly one valid deployment revision.",
    );
  }

  return Object.freeze({
    manifestReference: manifests[0],
    moduleScriptReference: moduleScripts[0],
    stylesheetReferences: Object.freeze([...stylesheets]),
    deploymentRevision: deploymentRevisions[0],
    localReferences: Object.freeze([
      ...new Set([...moduleScripts, ...localLinkReferences]),
    ]),
  });
}

export function validateWebManifest(source) {
  const manifest = parseJson(source, "The web app manifest");
  if (manifest.start_url !== "./" || manifest.scope !== "./") {
    throw new Error(
      "The web app manifest start_url and scope must both remain ./ for subpath hosting.",
    );
  }
  if (
    typeof manifest.name !== "string" ||
    manifest.name.length === 0 ||
    typeof manifest.short_name !== "string" ||
    manifest.short_name.length === 0
  ) {
    throw new Error("The web app manifest must retain its names.");
  }
  return manifest;
}

export function collectAssetManifestReferences(source) {
  const manifest = parseJson(source, "The Vite asset manifest");
  const entry = manifest["index.html"];
  if (!entry || entry.isEntry !== true || typeof entry.file !== "string") {
    throw new Error("The Vite asset manifest is missing its index entry.");
  }
  const references = new Set();
  for (const descriptor of Object.values(manifest)) {
    if (
      !descriptor ||
      typeof descriptor !== "object" ||
      Array.isArray(descriptor)
    )
      continue;
    for (const value of [
      descriptor.file,
      ...(Array.isArray(descriptor.css) ? descriptor.css : []),
      ...(Array.isArray(descriptor.assets) ? descriptor.assets : []),
    ]) {
      if (typeof value !== "string") continue;
      safeRelativeFile(`./${value}`, "Vite asset-manifest reference");
      references.add(`./${value}`);
    }
  }
  if (references.size === 0) {
    throw new Error("The Vite asset manifest contains no emitted files.");
  }
  return Object.freeze([...references].sort());
}

export function extractBuiltShellUrls(workerSource) {
  const prefix = "const BUILT_SHELL_URLS = ";
  const start = workerSource.indexOf(prefix);
  const end = start < 0 ? -1 : workerSource.indexOf(";", start + prefix.length);
  if (start < 0 || end < 0) {
    throw new Error("The emitted service worker has no built shell catalogue.");
  }
  let urls;
  try {
    urls = JSON.parse(workerSource.slice(start + prefix.length, end));
  } catch (error) {
    throw new Error(
      `The emitted service-worker shell catalogue is invalid: ${error.message}`,
    );
  }
  if (
    !Array.isArray(urls) ||
    urls.length === 0 ||
    urls.length > 2_048 ||
    new Set(urls).size !== urls.length
  ) {
    throw new Error(
      "The emitted service-worker shell catalogue must be a bounded unique array.",
    );
  }
  for (const [index, url] of urls.entries()) {
    safeRelativeFile(url, `Service-worker shell URL ${index}`);
  }
  for (const required of REQUIRED_SHELL_URLS) {
    if (!urls.includes(required)) {
      throw new Error(`The service-worker shell is missing ${required}.`);
    }
  }
  if (!/const BUILT_SHELL_VERSION = "[a-f0-9]{20}";/.test(workerSource)) {
    throw new Error("The emitted service worker has no built shell version.");
  }
  return Object.freeze([...urls]);
}

export function validateStaticClientOutput({
  outputRoot = DEFAULT_OUTPUT_ROOT,
  sourceManifestPath = DEFAULT_SOURCE_MANIFEST,
} = {}) {
  const resolvedRoot = path.resolve(outputRoot);
  if (!fs.existsSync(resolvedRoot)) {
    throw new Error("The static client output directory is missing.");
  }
  const rootInformation = fs.lstatSync(resolvedRoot);
  if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
    throw new Error("The static client output must be a plain directory.");
  }

  const requiredBytes = new Map();
  for (const relativePath of REQUIRED_OUTPUT_FILES) {
    requiredBytes.set(
      relativePath,
      assertPlainFile(resolvedRoot, relativePath, relativePath),
    );
  }
  if (!fs.existsSync(sourceManifestPath)) {
    throw new Error("The source web app manifest is missing.");
  }
  const sourceManifestInformation = fs.lstatSync(sourceManifestPath);
  if (
    !sourceManifestInformation.isFile() ||
    sourceManifestInformation.isSymbolicLink()
  ) {
    throw new Error("The source web app manifest must be a plain file.");
  }
  const sourceManifest = fs.readFileSync(sourceManifestPath);
  if (!requiredBytes.get("manifest.webmanifest").equals(sourceManifest)) {
    throw new Error(
      "The emitted web app manifest does not match the reviewed source manifest.",
    );
  }

  const index = inspectBuiltIndex(
    requiredBytes.get("index.html").toString("utf8"),
  );
  validateWebManifest(
    requiredBytes.get("manifest.webmanifest").toString("utf8"),
  );
  const assetReferences = collectAssetManifestReferences(
    requiredBytes.get("asset-manifest.json").toString("utf8"),
  );
  const shellUrls = extractBuiltShellUrls(
    requiredBytes.get("sw.js").toString("utf8"),
  );

  for (const reference of new Set([
    ...index.localReferences,
    ...assetReferences,
  ])) {
    if (!shellUrls.includes(reference)) {
      throw new Error(
        `The service-worker shell is missing emitted asset ${reference}.`,
      );
    }
  }

  for (const reference of new Set([
    ...index.localReferences,
    ...assetReferences,
    ...shellUrls,
  ])) {
    const relativePath = safeRelativeFile(reference, "Static client reference");
    assertPlainFile(resolvedRoot, relativePath, `Static client ${reference}`);
  }

  return Object.freeze({
    outputRoot: resolvedRoot,
    shellFileCount: shellUrls.length,
    assetFileCount: assetReferences.length,
    javascriptEntry: index.moduleScriptReference,
    deploymentRevision: index.deploymentRevision,
  });
}

function isMainModule() {
  return (
    typeof process.argv[1] === "string" &&
    import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  );
}

if (isMainModule()) {
  try {
    const result = validateStaticClientOutput();
    console.log(
      JSON.stringify({
        service: "static-client-validator",
        event: "static_client_validated",
        ...result,
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        service: "static-client-validator",
        event: "static_client_validation_failed",
        code: error.code || "static_client_validation_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  }
}
