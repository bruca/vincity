#!/usr/bin/env node

import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  collectAssetManifestReferences,
  extractBuiltShellUrls,
  inspectBuiltIndex,
  validateWebManifest,
} from "./validate-static-client.mjs";

const CURRENT_WORLD_MANIFEST =
  "./worlds/nha-trang-downtown-corridor-preview/manifest.json";
const DEFAULT_ATTEMPTS = 5;
const DEFAULT_RETRY_DELAY_MS = 4_000;
const RESPONSE_LIMITS = Object.freeze({
  index: 1 * 1024 * 1024,
  webManifest: 64 * 1024,
  worker: 2 * 1024 * 1024,
  assetManifest: 2 * 1024 * 1024,
  entryAsset: 600 * 1024,
  stylesheet: 1 * 1024 * 1024,
  worldManifest: 2 * 1024 * 1024,
});

export function normalizePagesBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("PAGES_URL must be an absolute GitHub Pages URL.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "PAGES_URL must be an HTTPS URL without credentials, query, or fragment.",
    );
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

export function resolveWithinPagesBase(reference, baseUrl, label) {
  const resolved = new URL(reference, baseUrl);
  if (
    resolved.origin !== baseUrl.origin ||
    !resolved.pathname.startsWith(baseUrl.pathname)
  ) {
    throw new Error(`${label} escapes the deployed Pages base path.`);
  }
  return resolved;
}

function cacheBusted(url, revision, attempt) {
  const candidate = new URL(url);
  candidate.searchParams.set(
    "vincity-deploy",
    `${String(revision || "unknown").slice(0, 64)}-${attempt}`,
  );
  return candidate;
}

async function responseText(response, maximumBytes, label) {
  const declaredLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    throw new Error(`${label} exceeds its ${maximumBytes}-byte smoke limit.`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > maximumBytes) {
    throw new Error(
      `${label} must contain 1-${maximumBytes} bytes; received ${bytes.length}.`,
    );
  }
  return bytes.toString("utf8");
}

async function fetchText({
  fetchImpl,
  url,
  baseUrl,
  revision,
  attempt,
  maximumBytes,
  label,
}) {
  const requestUrl = cacheBusted(url, revision, attempt);
  const response = await fetchImpl(requestUrl, {
    headers: {
      accept: "text/html,application/json,text/javascript,text/css,*/*;q=0.1",
      "cache-control": "no-cache",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`${label} returned HTTP ${response.status}.`);
  }
  if (response.url) {
    resolveWithinPagesBase(response.url, baseUrl, `${label} response URL`);
  }
  return responseText(response, maximumBytes, label);
}

function validateWorldManifest(source) {
  let manifest;
  try {
    manifest = JSON.parse(source);
  } catch (error) {
    throw new Error(`The deployed world manifest is invalid: ${error.message}`);
  }
  if (
    manifest?.releaseId !== "nha-trang-downtown-v3" ||
    manifest?.packId !== "nha-trang-downtown-corridor-preview" ||
    !Array.isArray(manifest.artifacts) ||
    manifest.artifacts.length === 0
  ) {
    throw new Error("The deployed world manifest is not the current v3 pack.");
  }
}

export async function inspectPagesDeployment({
  baseUrl,
  fetchImpl = fetch,
  revision = "unknown",
  attempt = 1,
}) {
  const normalizedBase =
    baseUrl instanceof URL
      ? normalizePagesBaseUrl(baseUrl.href)
      : normalizePagesBaseUrl(baseUrl);
  const get = (reference, maximumBytes, label) =>
    fetchText({
      fetchImpl,
      url: resolveWithinPagesBase(reference, normalizedBase, label),
      baseUrl: normalizedBase,
      revision,
      attempt,
      maximumBytes,
      label,
    });

  const indexHtml = await get("./", RESPONSE_LIMITS.index, "Deployed index");
  const index = inspectBuiltIndex(indexHtml);
  if (index.deploymentRevision !== revision) {
    throw new Error(
      `The deployed index revision ${index.deploymentRevision} does not match ${revision}.`,
    );
  }

  const [
    manifestSource,
    workerSource,
    assetManifestSource,
    worldManifestSource,
  ] = await Promise.all([
    get(
      index.manifestReference,
      RESPONSE_LIMITS.webManifest,
      "Web app manifest",
    ),
    get("./sw.js", RESPONSE_LIMITS.worker, "Service worker"),
    get(
      "./asset-manifest.json",
      RESPONSE_LIMITS.assetManifest,
      "Vite asset manifest",
    ),
    get(
      CURRENT_WORLD_MANIFEST,
      RESPONSE_LIMITS.worldManifest,
      "Current world manifest",
    ),
  ]);

  const webManifest = validateWebManifest(manifestSource);
  resolveWithinPagesBase(
    webManifest.start_url,
    normalizedBase,
    "Web app manifest start_url",
  );
  resolveWithinPagesBase(
    webManifest.scope,
    normalizedBase,
    "Web app manifest scope",
  );
  const shellUrls = extractBuiltShellUrls(workerSource);
  const assetReferences = collectAssetManifestReferences(assetManifestSource);
  validateWorldManifest(worldManifestSource);

  for (const reference of new Set([
    ...index.localReferences,
    ...assetReferences,
  ])) {
    if (
      (reference !== index.manifestReference &&
        !assetReferences.includes(reference)) ||
      !shellUrls.includes(reference)
    ) {
      throw new Error(
        `The deployed asset reference ${reference} is outside the verified shell closure.`,
      );
    }
  }

  await Promise.all([
    get(
      index.moduleScriptReference,
      RESPONSE_LIMITS.entryAsset,
      "Built JavaScript entry",
    ),
    get(
      index.stylesheetReferences[0],
      RESPONSE_LIMITS.stylesheet,
      "Built stylesheet",
    ),
  ]);

  return Object.freeze({
    baseUrl: normalizedBase.href,
    javascriptEntry: index.moduleScriptReference,
    shellFileCount: shellUrls.length,
    assetFileCount: assetReferences.length,
    deploymentRevision: index.deploymentRevision,
  });
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function verifyPagesDeployment({
  baseUrl,
  fetchImpl = fetch,
  revision = "unknown",
  attempts = DEFAULT_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  logger = console,
} = {}) {
  if (!Number.isSafeInteger(attempts) || attempts < 1 || attempts > 20) {
    throw new Error(
      "Pages smoke attempts must be an integer from 1 through 20.",
    );
  }
  if (
    !Number.isSafeInteger(retryDelayMs) ||
    retryDelayMs < 0 ||
    retryDelayMs > 10_000
  ) {
    throw new Error("Pages smoke retry delay must be 0-10000 milliseconds.");
  }

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await inspectPagesDeployment({
        baseUrl,
        fetchImpl,
        revision,
        attempt,
      });
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      logger.warn(
        `Pages smoke attempt ${attempt}/${attempts} failed: ${error.message}`,
      );
      await delay(retryDelayMs);
    }
  }
  throw new Error(
    `GitHub Pages did not serve the verified static client after ${attempts} attempts: ${lastError?.message || "unknown failure"}`,
  );
}

function isMainModule() {
  return (
    typeof process.argv[1] === "string" &&
    import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  );
}

if (isMainModule()) {
  try {
    const result = await verifyPagesDeployment({
      baseUrl: process.env.PAGES_URL,
      revision: process.env.VINCITY_DEPLOY_REVISION,
    });
    console.log(
      JSON.stringify({
        service: "pages-smoke",
        event: "pages_deployment_verified",
        ...result,
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        service: "pages-smoke",
        event: "pages_deployment_failed",
        code: error.code || "pages_deployment_failed",
        message: error.message,
      }),
    );
    process.exitCode = 1;
  }
}
