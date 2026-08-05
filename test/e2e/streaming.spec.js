const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

const TILE_ID_PATTERN = /^utm49n-s128-/;

const REMOTE_SOLO_STATE = Object.freeze({
  schemaVersion: 1,
  realm: "solo",
  worldReleaseId: "nha-trang-core-v1",
  view: {
    mode: "overview",
    center: {
      crs: "EPSG:4326",
      longitude: 109.1975,
      latitude: 12.24,
    },
    zoom: 15.4,
    bearing: 0,
    pitch: 0,
  },
  player: {
    position: {
      crs: "EPSG:4326",
      longitude: 109.1975,
      latitude: 12.24,
    },
    transport: "walking",
    checkpoint: null,
    scooterCheckpoint: null,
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
  }));
}

async function expectReadyStreaming(canvas) {
  await expect(canvas).toHaveAttribute("data-world-streaming-state", "ready", {
    timeout: 15_000,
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
  expect(snapshot.residentCount).toBeLessThanOrEqual(24);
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
    { timeout: 15_000 },
  );
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-world-tile-id", TILE_ID_PATTERN);
  const initial = await expectReadyStreaming(canvas);
  expect(initial.tileIds).toContain(initial.playerTileId);
  const renderArtifacts = await page.evaluate(async () => {
    const response = await fetch(
      "./worlds/nha-trang-downtown-preview/manifest.json",
      { cache: "no-cache" },
    );
    const manifest = await response.json();
    const absoluteUrl = (artifact) => new URL(artifact.url, response.url).href;
    return {
      compatibilityUrl: absoluteUrl(
        manifest.artifacts.find(({ id }) => id === "render-glb"),
      ),
      tileUrls: manifest.artifacts
        .filter(({ id }) => id.startsWith("render-street-lod0-"))
        .map(absoluteUrl),
    };
  });
  expect(requestedUrls).not.toContain(renderArtifacts.compatibilityUrl);
  expect(renderArtifacts.tileUrls.length).toBeGreaterThan(0);
  expect(
    renderArtifacts.tileUrls.some((tileUrl) => requestedUrls.includes(tileUrl)),
  ).toBe(true);

  const streetEventStart = await page.evaluate(
    () => window.__vincityStreamingEvents.length,
  );
  await page.getByRole("button", { name: "Street 3D" }).click();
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

  await page.getByRole("button", { name: "Top-down" }).click();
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
        clientX: bounds.left + bounds.width * 0.92,
        clientY: bounds.top + bounds.height * 0.88,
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
      { timeout: 15_000 },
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
