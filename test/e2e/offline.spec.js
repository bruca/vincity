const { test, expect } = require("@playwright/test");

const TEST_SOLO_STATE = Object.freeze({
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
  const residency = await canvas.evaluate((element) => ({
    count: Number(element.dataset.worldStreamingResidentCount),
    tileIds: (element.dataset.worldStreamingTileIds || "")
      .split(",")
      .filter(Boolean),
  }));
  expect(residency.count).toBeGreaterThan(0);
  expect(residency.count).toBeLessThanOrEqual(12);
  expect(residency.tileIds).toHaveLength(residency.count);
  expect(
    residency.tileIds.every((tileId) => /^utm49n-s128-/.test(tileId)),
  ).toBe(true);
  return residency.tileIds;
}

test("an explicitly installed downtown pack survives a real offline reload", async ({
  page,
  context,
}) => {
  const browserErrors = captureBrowserErrors(page);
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
    "Generated downtown pack ready",
    { timeout: 15_000 },
  );

  await page.getByRole("button", { name: /Download downtown/ }).click();
  await expect(page.locator("#offline-pack-status")).toContainText(
    "verified and saved",
    { timeout: 15_000 },
  );
  const canvas = page.locator("#world-canvas");
  const onlineTileIds = await expectVerifiedTileResidency(canvas);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("#world")).toHaveAttribute(
      "data-world-state",
      "ready",
      { timeout: 15_000 },
    );
    await expect(page.locator("#status")).toContainText(
      "Generated downtown pack ready",
    );
    await expect(page.locator("#offline-pack-status")).toContainText(
      "is saved",
    );
    await expect(canvas).toHaveAttribute("data-world-tile-id", /^utm49n-s128-/);
    const offlineTileIds = await expectVerifiedTileResidency(canvas);
    expect(offlineTileIds).toEqual(onlineTileIds);
    expect(browserErrors).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
});
