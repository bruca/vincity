const { test, expect } = require("@playwright/test");

const TILE_ID_PATTERN = /^utm49n-s512-/;
const RELEASE_ID = "nha-trang-downtown-v3";
const PACK_ID = "nha-trang-downtown-corridor-preview";
const PACK_KEY = `${RELEASE_ID}:${PACK_ID}`;
const WORLD_MANIFEST_PATH = `./worlds/${PACK_ID}/manifest.json`;
const MAX_OFFLINE_PACK_BYTES = 64 * 1024 * 1024;

const TEST_SOLO_STATE = Object.freeze({
  schemaVersion: 4,
  realm: "solo",
  worldReleaseId: RELEASE_ID,
  view: {
    mode: "overview",
    center: {
      crs: "EPSG:4326",
      longitude: 109.19585,
      latitude: 12.24155,
    },
    zoom: 15.4,
    bearing: 0,
    pitch: 0,
  },
  player: {
    position: {
      crs: "EPSG:4326",
      longitude: 109.19585,
      latitude: 12.24155,
    },
    transport: "walking",
    checkpoint: null,
    vehicleFleetCheckpoint: null,
  },
  claimedParcelIds: [],
});

function captureBrowserErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`console: ${message.text()}`);
    }
  });
  return errors;
}

async function expectVerifiedTileResidency(canvas) {
  await expect(canvas).toHaveAttribute("data-world-streaming-state", "ready", {
    timeout: 75_000,
  });
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-pending-count",
    "0",
  );
  await expect(canvas).toHaveAttribute("data-world-streaming-error-count", "0");
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-active-lod",
    "street-lod0",
  );
  const residency = await canvas.evaluate((element) => ({
    count: Number(element.dataset.worldStreamingResidentCount),
    limit: Number(element.dataset.worldStreamingResidentLimit),
    tileIds: (element.dataset.worldStreamingTileIds || "")
      .split(",")
      .filter(Boolean),
  }));
  expect(residency.count).toBeGreaterThan(0);
  expect(residency.limit).toBe(64);
  expect(residency.count).toBeLessThanOrEqual(residency.limit);
  expect(residency.tileIds).toHaveLength(residency.count);
  expect(
    residency.tileIds.every((tileId) => TILE_ID_PATTERN.test(tileId)),
  ).toBe(true);
  return residency.tileIds;
}

async function readOfflinePackMetadata(page) {
  return page.evaluate(
    ({ databaseName, storeName, packKey }) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => {
          request.transaction.abort();
          reject(new Error("The offline-pack metadata database is missing."));
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction(storeName, "readonly");
          const getRequest = transaction.objectStore(storeName).get(packKey);
          getRequest.onerror = () => reject(getRequest.error);
          getRequest.onsuccess = () => resolve(getRequest.result ?? null);
          transaction.oncomplete = () => database.close();
        };
      }),
    {
      databaseName: "vincity-offline-packs",
      storeName: "packs",
      packKey: PACK_KEY,
    },
  );
}

async function ownedOfflinePackCaches(page) {
  return page.evaluate(
    ({ releaseId, packId }) => {
      const prefix = `vincity-world-pack-v1-${releaseId}-${packId}-`;
      return caches
        .keys()
        .then((cacheNames) =>
          cacheNames.filter((name) => name.startsWith(prefix)),
        );
    },
    { releaseId: RELEASE_ID, packId: PACK_ID },
  );
}

test("the oversized v3 corridor fails closed before an offline-pack commit", async ({
  page,
}) => {
  test.slow();
  const browserErrors = captureBrowserErrors(page);
  const requestedWorldObjects = [];
  const requestedManifests = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith(`/worlds/${PACK_ID}/manifest.json`)) {
      requestedManifests.push(url.href);
    }
    if (url.pathname.includes(`/worlds/${PACK_ID}/objects/`)) {
      requestedWorldObjects.push(url.href);
    }
  });
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body:
        route.request().method() === "GET"
          ? JSON.stringify({ state: TEST_SOLO_STATE })
          : "{}",
    }),
  );
  await page.goto("./?world=downtown");
  await expect(page.locator("#status")).toContainText(
    "Nha Trang v3 downtown corridor ready: 30307 buildings",
    { timeout: 75_000 },
  );

  const manifestBudget = await page.evaluate(async (manifestPath) => {
    const response = await fetch(manifestPath, { cache: "no-cache" });
    const manifest = await response.json();
    return {
      releaseId: manifest.releaseId,
      packId: manifest.packId,
      artifactCount: manifest.artifacts.length,
      declaredBytes: manifest.artifacts.reduce(
        (total, artifact) => total + artifact.bytes,
        0,
      ),
      renderBytes: manifest.artifacts
        .filter(({ id }) => id.startsWith("render-street-lod0-"))
        .reduce((total, artifact) => total + artifact.bytes, 0),
    };
  }, WORLD_MANIFEST_PATH);
  expect(manifestBudget).toMatchObject({
    releaseId: RELEASE_ID,
    packId: PACK_ID,
    artifactCount: 235,
    renderBytes: 81_817_908,
    declaredBytes: 112_641_556,
  });
  expect(manifestBudget.renderBytes).toBeGreaterThan(MAX_OFFLINE_PACK_BYTES);

  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-world-tile-id", TILE_ID_PATTERN);
  await expectVerifiedTileResidency(canvas);
  expect(await ownedOfflinePackCaches(page)).toEqual([]);
  expect(await readOfflinePackMetadata(page)).toBeNull();

  const objectRequestCountBeforeInstall = requestedWorldObjects.length;
  const manifestRequestCountBeforeInstall = requestedManifests.length;
  const downloadButton = page.getByRole("button", {
    name: /Download downtown for offline play/,
  });
  await downloadButton.click();
  await expect(page.locator("#offline-pack-status")).toContainText(
    "The offline pack could not be downloaded",
    { timeout: 30_000 },
  );
  await expect(page.locator("#offline-pack-status")).toContainText(
    "Offline packs may contain at most 67108864 bytes",
  );

  expect(requestedManifests.length).toBeGreaterThan(
    manifestRequestCountBeforeInstall,
  );
  expect(requestedWorldObjects).toHaveLength(objectRequestCountBeforeInstall);
  expect(await ownedOfflinePackCaches(page)).toEqual([]);
  expect(await readOfflinePackMetadata(page)).toBeNull();
  await expect(downloadButton).toBeEnabled();
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
  );
  expect(browserErrors).toEqual([]);
});
