const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

const TILE_ID_PATTERN = /^utm49n-s512-/;
const WORLD_MANIFEST_PATH =
  "./worlds/nha-trang-downtown-corridor-preview/manifest.json";

const REMOTE_SOLO_STATE = Object.freeze({
  schemaVersion: 4,
  realm: "solo",
  worldReleaseId: "nha-trang-downtown-v3",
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

async function installDiagnostics(page) {
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`console: ${message.text()}`);
    }
  });
  await page.addInitScript(() => {
    window.__vincityStreamingEvents = [];
    document.addEventListener(
      "vincity:world-streaming-change",
      (event) => {
        window.__vincityStreamingEvents.push({
          state: event.detail.state,
          generation: event.detail.generation,
          residentCount: event.detail.residentCount,
          pendingCount: event.detail.pendingCount,
          errorCount: event.detail.errorCount,
          residentTileIds: [...event.detail.residentTileIds],
          activeLodIds: [...event.detail.activeLodIds],
        });
      },
      true,
    );
  });
  return errors;
}

async function streamingSnapshot(canvas) {
  return canvas.evaluate((element) => ({
    state: element.dataset.worldStreamingState,
    generation: Number(element.dataset.worldStreamingGeneration),
    residentCount: Number(element.dataset.worldStreamingResidentCount),
    pendingCount: Number(element.dataset.worldStreamingPendingCount),
    errorCount: Number(element.dataset.worldStreamingErrorCount),
    tileIds: (element.dataset.worldStreamingTileIds || "")
      .split(",")
      .filter(Boolean),
    activeLods: (element.dataset.worldStreamingActiveLod || "")
      .split(",")
      .filter(Boolean),
    focusTileId: element.dataset.worldStreamingFocusTileId,
    playerTileId: element.dataset.worldTileId,
    selectionSequence: Number(
      element.dataset.worldStreamingSelectionSequence || 0,
    ),
    residentLimit: Number(element.dataset.worldStreamingResidentLimit),
    startupCount: Number(element.dataset.worldStreamingStartupCount),
    startupResidentCount: Number(
      element.dataset.worldStreamingStartupResidentCount,
    ),
  }));
}

async function expectReadyStreaming(canvas) {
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
  const snapshot = await streamingSnapshot(canvas);
  expect(snapshot.residentCount).toBeGreaterThan(0);
  expect(snapshot.residentLimit).toBe(64);
  expect(snapshot.residentCount).toBeLessThanOrEqual(snapshot.residentLimit);
  expect(snapshot.tileIds).toHaveLength(snapshot.residentCount);
  expect(new Set(snapshot.tileIds).size).toBe(snapshot.tileIds.length);
  expect(snapshot.tileIds.every((tileId) => TILE_ID_PATTERN.test(tileId))).toBe(
    true,
  );
  expect(snapshot.activeLods).toEqual(["street-lod0"]);
  return snapshot;
}

function expectNoEmptyOrFailedStates(events) {
  expect(events.length).toBeGreaterThan(0);
  expect(events.map(({ state }) => state)).not.toContain("empty");
  expect(events.map(({ state }) => state)).not.toContain("error");
  expect(events.map(({ state }) => state)).not.toContain("degraded");
  expect(events.every(({ errorCount }) => errorCount === 0)).toBe(true);
}

test("verified render tiles stream by mode and corner focus", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await installDiagnostics(page);
  const requestedUrls = [];
  page.on("request", (request) => requestedUrls.push(request.url()));
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body:
        route.request().method() === "GET"
          ? JSON.stringify({ state: REMOTE_SOLO_STATE })
          : "{}",
    }),
  );

  await page.goto("./?world=downtown");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 75_000 },
  );
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-world-tile-id", TILE_ID_PATTERN);
  const initial = await expectReadyStreaming(canvas);
  expect(initial.startupCount).toBe(2);
  expect(initial.startupResidentCount).toBe(2);
  expect(initial.tileIds).toContain(initial.focusTileId);
  const renderArtifacts = await page.evaluate(async (manifestPath) => {
    const response = await fetch(manifestPath, { cache: "no-cache" });
    const manifest = await response.json();
    const absoluteUrl = (artifact) => new URL(artifact.url, response.url).href;
    return {
      releaseId: manifest.releaseId,
      packId: manifest.packId,
      artifactCount: manifest.artifacts.length,
      hasCompatibilityArtifact: manifest.artifacts.some(
        ({ id }) => id === "render-glb",
      ),
      tileUrls: manifest.artifacts
        .filter(({ id }) => id.startsWith("render-street-lod0-"))
        .map(absoluteUrl),
      buildingPresentationUrls: manifest.artifacts
        .filter(
          ({ mediaType }) =>
            mediaType === "application/vnd.vincity.building-presentation+json",
        )
        .map(absoluteUrl),
    };
  }, WORLD_MANIFEST_PATH);
  expect(renderArtifacts).toMatchObject({
    releaseId: "nha-trang-downtown-v3",
    packId: "nha-trang-downtown-corridor-preview",
    artifactCount: 235,
    hasCompatibilityArtifact: false,
  });
  expect(renderArtifacts.tileUrls).toHaveLength(114);
  expect(renderArtifacts.buildingPresentationUrls).toHaveLength(114);
  expect(
    renderArtifacts.tileUrls.some((tileUrl) => requestedUrls.includes(tileUrl)),
  ).toBe(true);
  expect(
    renderArtifacts.buildingPresentationUrls.some((sidecarUrl) =>
      requestedUrls.includes(sidecarUrl),
    ),
  ).toBe(true);

  const streetEventStart = await page.evaluate(
    () => window.__vincityStreamingEvents.length,
  );
  await page.locator("#street-button").click();
  await expect(canvas).toHaveAttribute("data-camera-mode", "street");
  await expect(canvas).toHaveAttribute("data-world-streaming-mode", "street");
  const street = await expectReadyStreaming(canvas);
  expect(street.generation).toBeGreaterThan(initial.generation);
  expect(street.focusTileId).toBe(street.playerTileId);
  expect(street.tileIds).toContain(street.focusTileId);
  expect(street.residentCount).toBeGreaterThan(1);
  expect(street.residentCount).toBeLessThanOrEqual(5);
  expect(street.tileIds.length).toBeLessThan(initial.tileIds.length);
  expectNoEmptyOrFailedStates(
    await page.evaluate(
      (start) => window.__vincityStreamingEvents.slice(start),
      streetEventStart,
    ),
  );

  await page.locator("#overview-button").click();
  await expect(canvas).toHaveAttribute("data-camera-mode", "overview");
  await expectReadyStreaming(canvas);
  const beforeCorner = await streamingSnapshot(canvas);
  const cornerEventStart = await page.evaluate(
    () => window.__vincityStreamingEvents.length,
  );
  await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    element.dispatchEvent(
      new MouseEvent("dblclick", {
        bubbles: true,
        cancelable: true,
        button: 0,
        // The fixed focus and camera bearing put this ground anchor beyond the
        // western core edge on both wide and narrow project viewports.
        clientX: bounds.left + bounds.width * 0.92,
        clientY: bounds.top + bounds.height * 0.12,
      }),
    );
  });
  await expect(canvas).toHaveAttribute(
    "data-overview-interaction",
    "double-click",
  );
  await expect
    .poll(
      async () =>
        Number(
          await canvas.getAttribute("data-world-streaming-selection-sequence"),
        ),
      { timeout: 75_000 },
    )
    .toBeGreaterThan(beforeCorner.selectionSequence);
  const corner = await expectReadyStreaming(canvas);
  expect(corner.focusTileId).not.toBe(beforeCorner.focusTileId);
  expect(corner.tileIds).not.toEqual(beforeCorner.tileIds);
  expect(corner.generation).toBeGreaterThan(beforeCorner.generation);
  expect(corner.tileIds).toContain(corner.focusTileId);
  expectNoEmptyOrFailedStates(
    await page.evaluate(
      (start) => window.__vincityStreamingEvents.slice(start),
      cornerEventStart,
    ),
  );
  expect(errors).toEqual([]);
});
